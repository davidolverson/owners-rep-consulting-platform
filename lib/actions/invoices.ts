"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  clients,
  engagements,
  expenses,
  invoiceLineItems,
  invoicePayments,
  invoices,
  timeEntries,
} from "@/lib/db/schema/invoicing";
import {
  ADJUSTMENT_GROUP_KEY,
  ADJUSTMENT_GROUP_LABEL,
  allocateInvoiceNumber,
  applyMarkupBps,
  assertTransition,
  buildInvoiceLines,
  dueDateFor,
  formatBps,
  formatCents,
  type DraftLine,
  type InvoiceTotals,
  type UnitLabel,
  invoiceFrom,
  MARKUP_GROUP_KEY,
  MARKUP_GROUP_LABEL,
  mintPublicToken,
  statusAfterPayment,
  todayIso,
  totalsFromLines,
} from "@/lib/invoicing";
import { resolveInvoiceIdByPublicToken } from "@/lib/queries/invoices";
import { sendInvoiceEmail } from "@/lib/notify-invoice";
import {
  assertIssuable,
  buildInvoiceSchema,
  invoiceDraftSchema,
  manualLineSchema,
  recordPaymentSchema,
} from "@/lib/validators/invoice";

/**
 * The only file allowed to write invoices, line items or payments.
 *
 * ONE DOOR: every field-mutating path passes through draftGuard(). One place to
 * audit beats a check spread across nine actions, because the tenth action
 * written six months from now is the one that forgets.
 *
 * WHAT FREEZES ON ISSUE: the number, the client, the title, the dates, the
 * terms, the currency, the printed notes, the payment instructions, the markup,
 * every snapshot total, the whole bill-to and from block, and every line item.
 * Deliberately still mutable: status (machine only), sent_at / sent_to_email,
 * paid_at, amount_paid_cents (recomputed from payments), the payments
 * themselves, the public token and its rotation stamps, view telemetry,
 * internal_notes and pay_url - none of which print as a financial term.
 */

export type InvoiceActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type IssueLike = { readonly path: readonly PropertyKey[]; readonly message: string };

function fieldErrorsFrom(issues: readonly IssueLike[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path[0]?.toString() ?? "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fieldErrors;
}

function isUuid(value: string): boolean {
  return z.string().uuid().safeParse(value).success;
}

function revalidate(id?: string, clientId?: string) {
  revalidatePath("/admin/invoices");
  if (id) revalidatePath(`/admin/invoices/${id}`);
  if (clientId) revalidatePath(`/admin/clients/${clientId}`);
  revalidatePath("/admin/clients");
}

/** The single freeze door. Returns a result to hand straight back, or null. */
type InvoiceActionFailure = Extract<InvoiceActionResult, { ok: false }>;

function draftGuard(
  invoice: { status: string } | null,
): InvoiceActionFailure | null {
  if (!invoice) return { ok: false, error: "That invoice no longer exists." };
  if (invoice.status !== "draft") {
    return {
      ok: false,
      error:
        "This invoice has already been issued, so its figures are locked. Correct it with a credit line on a new invoice.",
    };
  }
  return null;
}

/**
 * A persisted row narrowed back to the pure DraftLine the math module works in.
 * `unit_label` is a varchar in the database and a union in the math module, so
 * the narrowing happens here rather than with a cast.
 */
function toDraftLine(row: {
  sortOrder: number;
  kind: DraftLine["kind"];
  groupKey: string;
  groupLabel: string;
  lineDate: string | null;
  description: string;
  quantityHundredths: number;
  unitLabel: string;
  unitRateCents: number;
  amountCents: number;
  engagementId: string | null;
  sourceTimeEntryId: string | null;
  sourceExpenseId: string | null;
}): DraftLine {
  const unitLabel: UnitLabel = row.unitLabel === "hr" ? "hr" : "ea";
  return { ...row, unitLabel };
}

/** InvoiceTotals maps 1:1 onto the snapshot columns. */
function totalsColumns(totals: InvoiceTotals) {
  return {
    laborSubtotalCents: totals.laborSubtotalCents,
    expenseSubtotalCents: totals.expenseSubtotalCents,
    markupBaseCents: totals.markupBaseCents,
    markupBps: totals.markupBps,
    markupCents: totals.markupCents,
    discountCents: totals.discountCents,
    adjustmentCents: totals.adjustmentCents,
    subtotalCents: totals.subtotalCents,
    totalCents: totals.totalCents,
    laborHoursHundredths: totals.laborHoursHundredths,
  };
}

/**
 * The freeze door, INSIDE the transaction and holding the row lock.
 *
 * FIN-B-002 (REVIEW-NOTE). `draftGuard()` is applied to a row
 * read on a SEPARATE round trip before the transaction opens, so it is stale by
 * definition. Only the `invoices` header UPDATEs re-asserted
 * `status = 'draft'`; every invoice_line_items write and `recomputeTotals` did
 * not. So a concurrent `issueInvoice` could commit between an editor's read and
 * its write, and the editor would then DELETE and re-insert line items on the
 * now-issued invoice and rewrite its snapshot totals - the exact mutation the
 * header of this file declares impossible. The header UPDATE was correctly
 * refused by its predicate and returned 0 rows WITHOUT raising, so nothing
 * stopped the rest of the transaction.
 *
 * `for update` is what closes it: whoever gets the lock first wins, and the
 * loser re-reads a status that is no longer `draft` and throws, rolling the
 * whole transaction back rather than half-applying it.
 *
 * Call it as the FIRST statement of every draft-mutating transaction. That is
 * what makes "ONE DOOR" at the top of this file true rather than aspirational.
 */
class InvoiceFrozenError extends Error {}

async function assertDraftLocked(tx: Tx, invoiceId: string): Promise<void> {
  const [row] = await tx
    .select({ status: invoices.status })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .for("update")
    .limit(1);
  if (!row) throw new InvoiceFrozenError("That invoice no longer exists.");
  if (row.status !== "draft") {
    throw new InvoiceFrozenError(
      "This invoice has already been issued, so its figures are locked. Correct it with a credit line on a new invoice.",
    );
  }
}

/** Turns a lost race into the same answer the pre-flight guard would have given. */
function frozenResult(err: unknown): InvoiceActionFailure | null {
  return err instanceof InvoiceFrozenError ? { ok: false, error: err.message } : null;
}

async function recomputeTotals(
  tx: Tx,
  invoiceId: string,
  markupBps: number,
  markupBaseCents: number,
) {
  const rows = await tx
    .select()
    .from(invoiceLineItems)
    .where(eq(invoiceLineItems.invoiceId, invoiceId))
    .orderBy(asc(invoiceLineItems.sortOrder), asc(invoiceLineItems.createdAt));
  const totals = totalsFromLines(rows.map(toDraftLine), {
    markupBps,
    markupBaseCents,
  });
  await tx
    .update(invoices)
    .set({ ...totalsColumns(totals), updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId));
}

// ---- Draft create / edit ---------------------------------------------------

export async function createInvoiceDraft(
  input: unknown,
): Promise<InvoiceActionResult> {
  await requireSession();
  const parsed = invoiceDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  const data = parsed.data;

  try {
    const [client] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, data.clientId))
      .limit(1);
    if (!client) return { ok: false, error: "Pick a client that still exists." };

    const [row] = await db
      .insert(invoices)
      .values({
        clientId: data.clientId,
        title: data.title,
        termsNetDays: data.termsNetDays,
        markupBps: data.markupBps,
        notes: data.notes ?? null,
        internalNotes: data.internalNotes ?? null,
        payToName: data.payToName ?? null,
        payUrl: data.payUrl ?? null,
        paymentInstructions: data.paymentInstructions ?? "",
      })
      .returning({ id: invoices.id });
    revalidate(row!.id, data.clientId);
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("createInvoiceDraft failed", err);
    return { ok: false, error: "Couldn't start that invoice. Try again." };
  }
}

export async function updateInvoiceDraft(
  id: string,
  input: unknown,
): Promise<InvoiceActionResult> {
  await requireSession();
  if (!isUuid(id)) return { ok: false, error: "Invalid id." };

  const parsed = invoiceDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  const data = parsed.data;

  try {
    const [existing] = await db
      .select({
        status: invoices.status,
        clientId: invoices.clientId,
        markupBaseCents: invoices.markupBaseCents,
      })
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    const blocked = draftGuard(existing ?? null);
    if (blocked) return blocked;

    // Moving a draft to a different client once it has lines would leave one
    // client's hours priced onto another client's invoice. The form disables
    // the picker, but the form is not the security boundary.
    if (existing!.clientId !== data.clientId) {
      const [line] = await db
        .select({ id: invoiceLineItems.id })
        .from(invoiceLineItems)
        .where(eq(invoiceLineItems.invoiceId, id))
        .limit(1);
      if (line) {
        return {
          ok: false,
          error:
            "This invoice already has work on it, so it can't be moved to another client. Delete the draft and start a new one.",
        };
      }
    }

    await db.transaction(async (tx) => {
      await assertDraftLocked(tx, id);
      await tx
        .update(invoices)
        .set({
          clientId: data.clientId,
          title: data.title,
          termsNetDays: data.termsNetDays,
          markupBps: data.markupBps,
          notes: data.notes ?? null,
          internalNotes: data.internalNotes ?? null,
          payToName: data.payToName ?? null,
          payUrl: data.payUrl ?? null,
          paymentInstructions: data.paymentInstructions ?? "",
          updatedAt: new Date(),
        })
        .where(and(eq(invoices.id, id), eq(invoices.status, "draft")));

      // The markup row is materialized from the markup percentage, so a change
      // to the percentage has to reprice that row. Rebuilding it from the
      // already-persisted eligible base keeps the aggregate rule intact.
      await repriceMarkupRow(tx, id, data.markupBps, existing!.markupBaseCents);
    });

    revalidate(id, data.clientId);
    return { ok: true, id };
  } catch (err) {
    // FIN-B-002: a lost race must read as the freeze it is, not as a
    // generic save failure - the operator has to know their edit did not
    // land BECAUSE the invoice was issued underneath them.
    const frozen = frozenResult(err);
    if (frozen) return frozen;
    console.error("updateInvoiceDraft failed", err);
    return { ok: false, error: "Couldn't save those changes. Try again." };
  }
}

/**
 * Re-prices (or removes, or inserts) the single markup row from the persisted
 * eligible base. Never per line: three 3-cent expenses give 1 cent in aggregate
 * and 0 cents per line, and the printed row has to be the one the client can
 * check against the expense subtotal above it.
 */
async function repriceMarkupRow(
  tx: Tx,
  invoiceId: string,
  markupBps: number,
  markupBaseCents: number,
) {
  await tx
    .delete(invoiceLineItems)
    .where(
      and(eq(invoiceLineItems.invoiceId, invoiceId), eq(invoiceLineItems.kind, "markup")),
    );

  const markupCents = applyMarkupBps(markupBaseCents, markupBps);
  if (markupCents !== 0) {
    const [after] = await tx
      .select({ sortOrder: invoiceLineItems.sortOrder })
      .from(invoiceLineItems)
      .where(
        and(
          eq(invoiceLineItems.invoiceId, invoiceId),
          eq(invoiceLineItems.kind, "expense"),
        ),
      )
      .orderBy(sql`${invoiceLineItems.sortOrder} desc`)
      .limit(1);
    await tx.insert(invoiceLineItems).values({
      invoiceId,
      sortOrder: (after?.sortOrder ?? 0) + 1,
      kind: "markup",
      groupKey: MARKUP_GROUP_KEY,
      groupLabel: MARKUP_GROUP_LABEL,
      lineDate: null,
      description: `${formatBps(markupBps)} markup on reimbursable expenses (${formatCents(markupBaseCents)} basis)`,
      quantityHundredths: 100,
      unitLabel: "ea",
      unitRateCents: markupCents,
      amountCents: markupCents,
      engagementId: null,
      sourceTimeEntryId: null,
      sourceExpenseId: null,
    });
  }

  await recomputeTotals(tx, invoiceId, markupBps, markupBaseCents);
}

// ---- Build from unbilled work ----------------------------------------------

/**
 * Materializes the draft's line items from the selected unbilled work.
 *
 * Re-runnable while the invoice is a draft: it clears the previous selection's
 * stamps, rebuilds every labor / expense / markup row from scratch, and carries
 * any manually added discount or adjustment rows through untouched.
 *
 * The partial unique indexes on source_time_entry_id / source_expense_id mean a
 * concurrent build that tried to bill the same hour twice raises 23505 and the
 * whole transaction rolls back, rather than quietly double-charging.
 */
export async function buildInvoiceFromUnbilled(
  input: unknown,
): Promise<InvoiceActionResult> {
  await requireSession();
  const parsed = buildInvoiceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Pick at least one time entry or expense.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  const { invoiceId, clientId, timeEntryIds, expenseIds } = parsed.data;

  try {
    const [invoice] = await db
      .select({
        status: invoices.status,
        clientId: invoices.clientId,
        markupBps: invoices.markupBps,
      })
      .from(invoices)
      .where(eq(invoices.id, invoiceId))
      .limit(1);
    const blocked = draftGuard(invoice ?? null);
    if (blocked) return blocked;
    if (invoice!.clientId !== clientId) {
      return { ok: false, error: "That work belongs to a different client." };
    }

    // Scope every selected id to THIS client and to work that is either unbilled
    // or already on THIS draft. A selection that no longer qualifies is a stale
    // page, not a thing to silently drop.
    const entryRows = timeEntryIds.length
      ? await db
          .select({
            id: timeEntries.id,
            engagementId: timeEntries.engagementId,
            engagementTitle: engagements.title,
            engagementHourlyRateCents: engagements.hourlyRateCents,
            workDate: timeEntries.workDate,
            description: timeEntries.description,
            hoursHundredths: timeEntries.hoursHundredths,
            rateCentsOverride: timeEntries.rateCentsOverride,
          })
          .from(timeEntries)
          .innerJoin(engagements, eq(timeEntries.engagementId, engagements.id))
          .where(
            and(
              inArray(timeEntries.id, timeEntryIds),
              eq(engagements.clientId, clientId),
              eq(timeEntries.billable, true),
              or(
                isNull(timeEntries.invoiceId),
                eq(timeEntries.invoiceId, invoiceId),
              ),
            ),
          )
      : [];
    if (entryRows.length !== timeEntryIds.length) {
      return {
        ok: false,
        error:
          "Some of that time is already on another invoice. Reload the page and pick again.",
      };
    }

    const expenseRows = expenseIds.length
      ? await db
          .select({
            id: expenses.id,
            engagementId: expenses.engagementId,
            engagementTitle: engagements.title,
            expenseDate: expenses.expenseDate,
            description: expenses.description,
            vendor: expenses.vendor,
            amountCents: expenses.amountCents,
            markupApplies: expenses.markupApplies,
          })
          .from(expenses)
          .innerJoin(engagements, eq(expenses.engagementId, engagements.id))
          .where(
            and(
              inArray(expenses.id, expenseIds),
              eq(engagements.clientId, clientId),
              eq(expenses.billable, true),
              or(isNull(expenses.invoiceId), eq(expenses.invoiceId, invoiceId)),
            ),
          )
      : [];
    if (expenseRows.length !== expenseIds.length) {
      return {
        ok: false,
        error:
          "Some of those expenses are already on another invoice. Reload the page and pick again.",
      };
    }

    // Manual discount / adjustment rows survive a rebuild.
    const manualRows = await db
      .select()
      .from(invoiceLineItems)
      .where(
        and(
          eq(invoiceLineItems.invoiceId, invoiceId),
          inArray(invoiceLineItems.kind, ["discount", "adjustment"]),
        ),
      )
      .orderBy(asc(invoiceLineItems.sortOrder));

    const built = buildInvoiceLines({
      expenses: expenseRows,
      timeEntries: entryRows,
      markupBps: invoice!.markupBps,
      manualLines: manualRows.map((row) => ({
        kind: row.kind === "discount" ? ("discount" as const) : ("adjustment" as const),
        label: row.groupLabel,
        description: row.description,
        lineDate: row.lineDate,
        amountCents: row.amountCents,
      })),
    });

    await db.transaction(async (tx) => {
      await assertDraftLocked(tx, invoiceId);
      await tx
        .delete(invoiceLineItems)
        .where(eq(invoiceLineItems.invoiceId, invoiceId));
      await tx
        .update(timeEntries)
        .set({ invoiceId: null, invoicedAt: null })
        .where(eq(timeEntries.invoiceId, invoiceId));
      await tx
        .update(expenses)
        .set({ invoiceId: null, invoicedAt: null })
        .where(eq(expenses.invoiceId, invoiceId));

      if (built.lines.length > 0) {
        await tx
          .insert(invoiceLineItems)
          .values(built.lines.map((line) => ({ invoiceId, ...line })));
      }

      const now = new Date();
      if (timeEntryIds.length > 0) {
        await tx
          .update(timeEntries)
          .set({ invoiceId, invoicedAt: now })
          .where(inArray(timeEntries.id, timeEntryIds));
      }
      if (expenseIds.length > 0) {
        await tx
          .update(expenses)
          .set({ invoiceId, invoicedAt: now })
          .where(inArray(expenses.id, expenseIds));
      }

      await tx
        .update(invoices)
        .set({ ...totalsColumns(built.totals), updatedAt: now })
        .where(and(eq(invoices.id, invoiceId), eq(invoices.status, "draft")));
    });

    revalidate(invoiceId, clientId);
    return { ok: true, id: invoiceId };
  } catch (err) {
    // FIN-B-002: a lost race must read as the freeze it is, not as a
    // generic save failure - the operator has to know their edit did not
    // land BECAUSE the invoice was issued underneath them.
    const frozen = frozenResult(err);
    if (frozen) return frozen;
    console.error("buildInvoiceFromUnbilled failed", err);
    return {
      ok: false,
      error: "Couldn't build those lines. Nothing was changed. Reload and try again.",
    };
  }
}

// ---- Manual lines ----------------------------------------------------------

export async function addManualLine(input: unknown): Promise<InvoiceActionResult> {
  await requireSession();
  const parsed = manualLineSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  const data = parsed.data;

  try {
    const [invoice] = await db
      .select({
        status: invoices.status,
        clientId: invoices.clientId,
        markupBps: invoices.markupBps,
        markupBaseCents: invoices.markupBaseCents,
      })
      .from(invoices)
      .where(eq(invoices.id, data.invoiceId))
      .limit(1);
    const blocked = draftGuard(invoice ?? null);
    if (blocked) return blocked;

    await db.transaction(async (tx) => {
      await assertDraftLocked(tx, data.invoiceId);
      const [last] = await tx
        .select({ sortOrder: invoiceLineItems.sortOrder })
        .from(invoiceLineItems)
        .where(eq(invoiceLineItems.invoiceId, data.invoiceId))
        .orderBy(sql`${invoiceLineItems.sortOrder} desc`)
        .limit(1);

      await tx.insert(invoiceLineItems).values({
        invoiceId: data.invoiceId,
        sortOrder: (last?.sortOrder ?? 0) + 10,
        kind: data.kind,
        groupKey: ADJUSTMENT_GROUP_KEY,
        groupLabel: ADJUSTMENT_GROUP_LABEL,
        lineDate: data.lineDate,
        description: data.description ?? data.label,
        quantityHundredths: 100,
        unitLabel: "ea",
        unitRateCents: data.amountCents,
        amountCents: data.amountCents,
      });

      await recomputeTotals(
        tx,
        data.invoiceId,
        invoice!.markupBps,
        invoice!.markupBaseCents,
      );
    });

    revalidate(data.invoiceId, invoice!.clientId);
    return { ok: true, id: data.invoiceId };
  } catch (err) {
    // FIN-B-002: a lost race must read as the freeze it is, not as a
    // generic save failure - the operator has to know their edit did not
    // land BECAUSE the invoice was issued underneath them.
    const frozen = frozenResult(err);
    if (frozen) return frozen;
    console.error("addManualLine failed", err);
    return { ok: false, error: "Couldn't add that line. Try again." };
  }
}

/**
 * Removes a discount or adjustment row. Labor and expense rows are removed by
 * unticking them in the builder, so that the source entry is released back to
 * "unbilled" in the same transaction rather than orphaned.
 */
export async function removeManualLine(
  invoiceId: string,
  lineId: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(invoiceId) || !isUuid(lineId)) return { ok: false };

  try {
    const [invoice] = await db
      .select({
        status: invoices.status,
        clientId: invoices.clientId,
        markupBps: invoices.markupBps,
        markupBaseCents: invoices.markupBaseCents,
      })
      .from(invoices)
      .where(eq(invoices.id, invoiceId))
      .limit(1);
    const blocked = draftGuard(invoice ?? null);
    if (blocked) return { ok: false, error: blocked.error };

    const [line] = await db
      .select({ kind: invoiceLineItems.kind })
      .from(invoiceLineItems)
      .where(
        and(eq(invoiceLineItems.id, lineId), eq(invoiceLineItems.invoiceId, invoiceId)),
      )
      .limit(1);
    if (!line) return { ok: true };
    if (line.kind !== "discount" && line.kind !== "adjustment") {
      return {
        ok: false,
        error: "Untick the item in the builder instead - that releases the work back to unbilled.",
      };
    }

    await db.transaction(async (tx) => {
      await assertDraftLocked(tx, invoiceId);
      await tx.delete(invoiceLineItems).where(eq(invoiceLineItems.id, lineId));
      await recomputeTotals(
        tx,
        invoiceId,
        invoice!.markupBps,
        invoice!.markupBaseCents,
      );
    });

    revalidate(invoiceId, invoice!.clientId);
    return { ok: true };
  } catch (err) {
    // FIN-B-002: a lost race must read as the freeze it is, not as a
    // generic save failure - the operator has to know their edit did not
    // land BECAUSE the invoice was issued underneath them.
    const frozen = frozenResult(err);
    if (frozen) return frozen;
    console.error("removeManualLine failed", err);
    return { ok: false, error: "Couldn't remove that line." };
  }
}

// ---- Issue -----------------------------------------------------------------

/**
 * Burns the number, freezes the document, and mints the client's link.
 *
 * The number comes from `nextval` INSIDE the transaction, so two concurrent
 * issues can never collide. The final UPDATE is conditional on the row still
 * being a draft, so a race loses loudly instead of issuing twice.
 */
export async function issueInvoice(id: string): Promise<InvoiceActionResult> {
  await requireSession();
  if (!isUuid(id)) return { ok: false, error: "Invalid id." };

  try {
    const [head] = await db
      .select({ invoice: invoices, client: clients })
      .from(invoices)
      .innerJoin(clients, eq(invoices.clientId, clients.id))
      .where(eq(invoices.id, id))
      .limit(1);
    const blocked = draftGuard(head?.invoice ?? null);
    if (blocked) return blocked;

    const invoice = head!.invoice;
    const client = head!.client;

    const lines = await db
      .select()
      .from(invoiceLineItems)
      .where(eq(invoiceLineItems.invoiceId, id))
      .orderBy(asc(invoiceLineItems.sortOrder));

    const check = assertIssuable(
      {
        status: invoice.status,
        issueDate: invoice.issueDate,
        termsNetDays: invoice.termsNetDays,
        markupBps: invoice.markupBps,
        markupBaseCents: invoice.markupBaseCents,
        paymentInstructions: invoice.paymentInstructions,
      },
      {
        contactName: client.contactName,
        streetLine1: client.streetLine1,
        city: client.city,
        state: client.state,
        postalCode: client.postalCode,
        email: client.email,
      },
      lines.map(toDraftLine),
    );
    if (!check.ok) {
      return { ok: false, error: check.blockers.join(" ") };
    }

    const issueDate = invoice.issueDate ?? todayIso();
    const dueDate = dueDateFor(issueDate, invoice.termsNetDays);
    const publicToken = mintPublicToken();
    const now = new Date();

    await db.transaction(async (tx) => {
      await assertDraftLocked(tx, id);
      const allocated = await allocateInvoiceNumber(tx);
      const updated = await tx
        .update(invoices)
        .set({
          number: allocated.number,
          numberSeq: allocated.numberSeq,
          status: "issued",
          issueDate,
          dueDate,
          publicToken,
          publicTokenIssuedAt: now,
          billToContactName: client.contactName,
          billToCompany: client.companyName,
          billToStreetLine1: client.streetLine1,
          billToStreetLine2: client.streetLine2,
          billToCity: client.city,
          billToState: client.state,
          billToPostalCode: client.postalCode,
          billToCountry: client.country,
          billToEmail: client.email,
          fromName: invoiceFrom.name,
          fromStreet: invoiceFrom.street,
          fromCityLine: invoiceFrom.cityLine,
          fromEmail: invoiceFrom.email,
          fromPhone: invoiceFrom.phone,
          updatedAt: now,
        })
        .where(and(eq(invoices.id, id), eq(invoices.status, "draft")))
        .returning({ id: invoices.id });
      if (updated.length === 0) {
        throw new Error("Invoice left draft while it was being issued.");
      }
    });

    revalidate(id, invoice.clientId);
    return { ok: true, id };
  } catch (err) {
    // FIN-B-002: a lost race must read as the freeze it is, not as a
    // generic save failure - the operator has to know their edit did not
    // land BECAUSE the invoice was issued underneath them.
    const frozen = frozenResult(err);
    if (frozen) return frozen;
    console.error("issueInvoice failed", err);
    return { ok: false, error: "Couldn't issue that invoice. Nothing was changed." };
  }
}

// ---- Delivery --------------------------------------------------------------

export type SendResult =
  | { ok: true; to: string; delivered: boolean }
  | { ok: false; error: string };

/**
 * Emails the client their link. Impossible from a draft: a draft has no number
 * and no token, so there is nothing honest to send.
 */
export async function emailInvoice(
  id: string,
  overrideEmail?: string,
): Promise<SendResult> {
  await requireSession();
  if (!isUuid(id)) return { ok: false, error: "Invalid id." };

  const parsedEmail = overrideEmail?.trim()
    ? z.string().email().safeParse(overrideEmail.trim())
    : null;
  if (parsedEmail && !parsedEmail.success) {
    return { ok: false, error: "That doesn't look like an email address." };
  }

  try {
    const [head] = await db
      .select({ invoice: invoices, client: clients })
      .from(invoices)
      .innerJoin(clients, eq(invoices.clientId, clients.id))
      .where(eq(invoices.id, id))
      .limit(1);
    if (!head) return { ok: false, error: "That invoice no longer exists." };

    const invoice = head.invoice;
    if (invoice.status === "draft") {
      return { ok: false, error: "Issue the invoice before sending it." };
    }
    if (invoice.status === "void") {
      return { ok: false, error: "This invoice is void. It can't be sent." };
    }
    if (!invoice.publicToken || !invoice.number) {
      return {
        ok: false,
        error: "This invoice has no live link. Create a new link first, then send.",
      };
    }

    const to = parsedEmail?.data ?? invoice.billToEmail ?? head.client.email;
    if (!to) {
      return {
        ok: false,
        error: "This client has no email address. Add one, or copy the link and send it yourself.",
      };
    }

    const delivered = await sendInvoiceEmail({
      number: invoice.number,
      title: invoice.title,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      totalCents: invoice.totalCents,
      amountPaidCents: invoice.amountPaidCents,
      publicToken: invoice.publicToken,
      contactName: invoice.billToContactName ?? head.client.contactName,
      fromName: invoice.fromName,
      fromEmail: invoice.fromEmail,
      fromPhone: invoice.fromPhone,
      to,
    });

    // sent_at is a claim about the world, so it is only written when a message
    // actually left the building. Recording a failed send as sent is worse than
    // not sending at all: the admin screen then reads "Sent Aug 4, 2026 to
    // client@example.com" forever and nobody ever chases it.
    if (!delivered) {
      return {
        ok: false,
        error:
          process.env.NODE_ENV === "production"
            ? "That email did not go out, so nothing was recorded as sent. Copy the link and send it yourself, or try again."
            : "Email only goes out from the live site, so nothing was sent and nothing was recorded. Copy the link if you need to test it.",
      };
    }

    await db
      .update(invoices)
      .set({ sentAt: new Date(), sentToEmail: to, updatedAt: new Date() })
      .where(eq(invoices.id, id));

    revalidate(id, invoice.clientId);
    return { ok: true, to, delivered };
  } catch (err) {
    console.error("emailInvoice failed", err);
    return { ok: false, error: "Couldn't send that invoice." };
  }
}

/** Records that it went out some other way - handed over, printed, posted. */
export async function markInvoiceSent(
  id: string,
  note?: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(id)) return { ok: false };
  try {
    const [invoice] = await db
      .select({ status: invoices.status, clientId: invoices.clientId })
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!invoice) return { ok: false, error: "That invoice no longer exists." };
    if (invoice.status === "draft") {
      return { ok: false, error: "Issue the invoice before marking it sent." };
    }
    await db
      .update(invoices)
      .set({
        sentAt: new Date(),
        sentToEmail: note?.trim() ? note.trim().slice(0, 255) : null,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, id));
    revalidate(id, invoice.clientId);
    return { ok: true };
  } catch (err) {
    console.error("markInvoiceSent failed", err);
    return { ok: false, error: "Couldn't record that." };
  }
}

// ---- Payments --------------------------------------------------------------

/**
 * Paid state is DERIVED from recorded money. There is no "mark as paid" that
 * writes a status without a payment behind it, which is what makes "marked
 * paid, nothing received" unrepresentable.
 *
 * assertTransition is deliberately NOT applied here: statusAfterPayment IS the
 * derivation, and deleting the last payment from a paid invoice legitimately
 * lands back on `issued`, which the hand-driven transition table does not list.
 */
export async function recordPayment(input: unknown): Promise<InvoiceActionResult> {
  await requireSession();
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  const data = parsed.data;

  try {
    const [invoice] = await db
      .select({
        status: invoices.status,
        clientId: invoices.clientId,
        totalCents: invoices.totalCents,
      })
      .from(invoices)
      .where(eq(invoices.id, data.invoiceId))
      .limit(1);
    if (!invoice) return { ok: false, error: "That invoice no longer exists." };
    if (invoice.status === "draft") {
      return { ok: false, error: "Issue the invoice before recording a payment." };
    }
    if (invoice.status === "void") {
      return { ok: false, error: "This invoice is void. Payments can't be recorded against it." };
    }
    // The guards above are for the ERROR MESSAGE - they run on the pooled
    // connection and are stale by definition. syncPaidState re-reads status
    // under a row lock inside the transaction and is what actually decides.
    await db.transaction(async (tx) => {
      await tx.insert(invoicePayments).values({
        invoiceId: data.invoiceId,
        receivedDate: data.receivedDate,
        amountCents: data.amountCents,
        method: data.method,
        reference: data.reference ?? null,
        note: data.note ?? null,
      });
      await syncPaidState(tx, data.invoiceId);
    });

    revalidate(data.invoiceId, invoice.clientId);
    return { ok: true, id: data.invoiceId };
  } catch (err) {
    console.error("recordPayment failed", err);
    return { ok: false, error: "Couldn't record that payment." };
  }
}

export async function deletePayment(
  invoiceId: string,
  paymentId: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(invoiceId) || !isUuid(paymentId)) return { ok: false };

  try {
    const [invoice] = await db
      .select({
        status: invoices.status,
        clientId: invoices.clientId,
        totalCents: invoices.totalCents,
      })
      .from(invoices)
      .where(eq(invoices.id, invoiceId))
      .limit(1);
    if (!invoice) return { ok: false, error: "That invoice no longer exists." };
    if (invoice.status === "draft" || invoice.status === "void") {
      return { ok: false, error: "There are no payments to remove here." };
    }
    // Same shape as recordPayment: the guard above is for the message, the
    // locked re-read inside syncPaidState is the decision.
    await db.transaction(async (tx) => {
      await tx
        .delete(invoicePayments)
        .where(
          and(
            eq(invoicePayments.id, paymentId),
            eq(invoicePayments.invoiceId, invoiceId),
          ),
        );
      await syncPaidState(tx, invoiceId);
    });

    revalidate(invoiceId, invoice.clientId);
    return { ok: true };
  } catch (err) {
    console.error("deletePayment failed", err);
    return { ok: false, error: "Couldn't remove that payment." };
  }
}

/**
 * Recomputes amount_paid_cents and the derived status from the payment rows.
 *
 * ⛔ READS STATUS AND TOTAL ITSELF, INSIDE THE TRANSACTION, UNDER A ROW LOCK.
 * It used to be handed both by the caller, which read them on the pooled
 * connection BEFORE opening its transaction. That is FIN-B-001
 * (REVIEW-NOTE): between the caller's read and its write,
 * another admin could void the invoice, and this function would then write
 * `status = 'paid'` computed from the stale captured status, with no status
 * predicate on the UPDATE. The result is an invoice carrying `voided_at`, a
 * void reason and a NULL public token that reads `paid` - while the time
 * entries and expenses it covered have already been released back to the
 * unbilled pool by voidInvoice and will be billed again on the replacement.
 * `void` is terminal (TRANSITIONS.void = []) and assertTransition is
 * deliberately not applied on this path, so nothing else catches it.
 *
 * `for update` is what actually closes it: the voiding transaction holds the
 * row lock, we block until it commits, and the re-read then sees `void`. The
 * status predicate on the UPDATE is the second line of defence, and it throws
 * rather than no-opping so the payment insert rolls back with it - a silently
 * skipped UPDATE would leave the payment row attached to an invoice whose
 * totals never moved.
 */
async function syncPaidState(tx: Tx, invoiceId: string) {
  const [live] = await tx
    .select({ status: invoices.status, totalCents: invoices.totalCents })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .for("update")
    .limit(1);

  if (!live) throw new Error(`syncPaidState: invoice ${invoiceId} no longer exists`);
  if (live.status === "void" || live.status === "draft") {
    throw new Error(
      `syncPaidState: invoice ${invoiceId} became ${live.status} while this change was in flight`,
    );
  }

  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${invoicePayments.amountCents}), 0)` })
    .from(invoicePayments)
    .where(eq(invoicePayments.invoiceId, invoiceId));
  const paidCents = Number(row?.total ?? 0);
  const status = statusAfterPayment(live.status, live.totalCents, paidCents);

  const written = await tx
    .update(invoices)
    .set({
      amountPaidCents: paidCents,
      status,
      paidAt: status === "paid" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(invoices.id, invoiceId),
        inArray(invoices.status, ["issued", "partially_paid", "paid"]),
      ),
    )
    .returning({ id: invoices.id });

  if (written.length !== 1) {
    throw new Error(
      `syncPaidState: refused to write paid state for ${invoiceId} - status moved under us`,
    );
  }
}

// ---- Void, links, duplicate, delete -----------------------------------------

export async function voidInvoice(
  id: string,
  reason: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(id)) return { ok: false };

  const trimmed = reason.trim();
  if (trimmed.length < 3) {
    return { ok: false, error: "Say why this invoice is being voided." };
  }
  if (trimmed.length > 300) {
    return { ok: false, error: "Keep the reason under 300 characters." };
  }

  try {
    const [invoice] = await db
      .select({ status: invoices.status, clientId: invoices.clientId })
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!invoice) return { ok: false, error: "That invoice no longer exists." };

    // A draft has no number to keep on the record, which is the entire point of
    // voiding. Voiding one would strand it: deleteDraftInvoice refuses anything
    // that is not a draft, so the row could never be removed either.
    if (invoice.status === "draft") {
      return {
        ok: false,
        error:
          "This is still a draft, so there is no number to keep on the record. Delete it instead - that releases every hour and receipt back to unbilled.",
      };
    }

    try {
      assertTransition(invoice.status, "void");
    } catch {
      return { ok: false, error: "This invoice is already void." };
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      // Voiding revokes the client's link in the SAME write. The number, the
      // lines, the printed amounts and the payment history all stay, so the
      // trail survives.
      await tx
        .update(invoices)
        .set({
          status: "void",
          voidedAt: now,
          voidReason: trimmed,
          publicToken: null,
          updatedAt: now,
        })
        .where(eq(invoices.id, id));

      // A void invoice bills nothing, so the work it covered is unbilled again.
      // Without this the hours and receipts are stranded forever: they are
      // invisible to getUnbilledTimeEntries / getUnbilledExpenses (both require
      // invoice_id is null), refused by the edit and delete actions ("already on
      // invoice LC-1001"), and unbillable anywhere else.
      await tx
        .update(timeEntries)
        .set({ invoiceId: null, invoicedAt: null })
        .where(eq(timeEntries.invoiceId, id));
      await tx
        .update(expenses)
        .set({ invoiceId: null, invoicedAt: null })
        .where(eq(expenses.invoiceId, id));

      // invoice_line_items_source_time_entry_key / _source_expense_key are
      // GLOBAL partial unique indexes, so a retained void line would still own
      // its source id and block the replacement invoice from ever billing that
      // hour again. Dropping the pointer is what makes re-billing possible; the
      // money is already frozen in amount_cents, and the date, the wording and
      // the engagement stay on the row, so the void document still prints
      // exactly what it printed.
      await tx
        .update(invoiceLineItems)
        .set({ sourceTimeEntryId: null, sourceExpenseId: null })
        .where(eq(invoiceLineItems.invoiceId, id));
    });

    revalidate(id, invoice.clientId);
    return { ok: true };
  } catch (err) {
    console.error("voidInvoice failed", err);
    return { ok: false, error: "Couldn't void that invoice." };
  }
}

/** New link, old link dead. For "I sent it to the wrong address". */
export async function rotatePublicToken(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(id)) return { ok: false };
  try {
    const [invoice] = await db
      .select({ status: invoices.status, clientId: invoices.clientId })
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!invoice) return { ok: false, error: "That invoice no longer exists." };
    if (invoice.status === "draft") {
      return { ok: false, error: "A draft has no client link yet." };
    }
    if (invoice.status === "void") {
      return { ok: false, error: "A void invoice can't have a live link." };
    }
    await db
      .update(invoices)
      .set({
        publicToken: mintPublicToken(),
        publicTokenIssuedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, id));
    revalidate(id, invoice.clientId);
    return { ok: true };
  } catch (err) {
    console.error("rotatePublicToken failed", err);
    return { ok: false, error: "Couldn't make a new link." };
  }
}

export async function revokePublicToken(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(id)) return { ok: false };
  try {
    const [invoice] = await db
      .select({ clientId: invoices.clientId })
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!invoice) return { ok: true };
    await db
      .update(invoices)
      .set({ publicToken: null, updatedAt: new Date() })
      .where(eq(invoices.id, id));
    revalidate(id, invoice.clientId);
    return { ok: true };
  } catch (err) {
    console.error("revokePublicToken failed", err);
    return { ok: false, error: "Couldn't switch that link off." };
  }
}

/**
 * Copies the HEADER of an invoice into a fresh draft: same client, terms,
 * markup, notes and payment instructions. Labor and expense lines are
 * deliberately not copied - that work is already billed, and the source is what
 * the new invoice's builder reads from.
 */
export async function duplicateInvoice(id: string): Promise<InvoiceActionResult> {
  await requireSession();
  if (!isUuid(id)) return { ok: false, error: "Invalid id." };

  try {
    const [source] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!source) return { ok: false, error: "That invoice no longer exists." };

    const [row] = await db
      .insert(invoices)
      .values({
        clientId: source.clientId,
        title: `${source.title} (copy)`.slice(0, 200),
        termsNetDays: source.termsNetDays,
        markupBps: source.markupBps,
        notes: source.notes,
        internalNotes: source.internalNotes,
        paymentInstructions: source.paymentInstructions,
        payToName: source.payToName,
        payUrl: source.payUrl,
      })
      .returning({ id: invoices.id });

    revalidate(row!.id, source.clientId);
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("duplicateInvoice failed", err);
    return { ok: false, error: "Couldn't duplicate that invoice." };
  }
}

/** The only delete. Drafts only, and only when no money has been recorded. */
export async function deleteDraftInvoice(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!isUuid(id)) return { ok: false };

  try {
    const [invoice] = await db
      .select({ status: invoices.status, clientId: invoices.clientId })
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!invoice) return { ok: true };
    if (invoice.status !== "draft") {
      return {
        ok: false,
        error: "Issued invoices are never deleted. Void it instead so the number stays on the record.",
      };
    }
    const payments = await db
      .select({ id: invoicePayments.id })
      .from(invoicePayments)
      .where(eq(invoicePayments.invoiceId, id))
      .limit(1);
    if (payments.length > 0) {
      return { ok: false, error: "This invoice has payments recorded against it." };
    }

    await db.transaction(async (tx) => {
      /**
       * FIN-B-003. The same shape as FIN-B-001 and FIN-B-002, on the one path
       * that did not get the door.
       *
       * The status check above runs on a SEPARATE round trip before this
       * transaction opens, and the DELETE below carries no status predicate, so
       * `issueInvoice` committing in between meant this deleted an ISSUED
       * invoice. That is worse than the edit races already closed: issuing
       * consumes `invoice_number_seq`, and a sequence does not roll back, so the
       * row vanishes and its number is permanently missing from a ledger whose
       * entire purpose is an unbroken sequence. The released time entries and
       * expenses then return to the unbilled pool and can be billed a SECOND
       * time, against an invoice the client may already have been emailed.
       *
       * Re-asserted under the row lock, so the loser of the race rolls back
       * whole instead of half-applying the release.
       */
      await assertDraftLocked(tx, id);

      // Payments were also checked outside the transaction. Re-check them here
      // for the same reason, now that the row is held.
      const held = await tx
        .select({ id: invoicePayments.id })
        .from(invoicePayments)
        .where(eq(invoicePayments.invoiceId, id))
        .limit(1);
      if (held.length > 0) {
        throw new InvoiceFrozenError(
          "This invoice has payments recorded against it.",
        );
      }

      // Release the work first, or the sources keep pointing at a dead invoice.
      await tx
        .update(timeEntries)
        .set({ invoiceId: null, invoicedAt: null })
        .where(eq(timeEntries.invoiceId, id));
      await tx
        .update(expenses)
        .set({ invoiceId: null, invoicedAt: null })
        .where(eq(expenses.invoiceId, id));
      await tx.delete(invoices).where(eq(invoices.id, id));
    });

    revalidate(undefined, invoice.clientId);
    return { ok: true };
  } catch (err) {
    // A lost race reads as the freeze it is, with the reason, rather than as a
    // generic failure the operator would just retry.
    const frozen = frozenResult(err);
    if (frozen) return frozen;
    console.error("deleteDraftInvoice failed", err);
    return { ok: false, error: "Couldn't delete that draft." };
  }
}

/**
 * The only write reachable without a session, and the only reason it is safe:
 * it takes nothing but a 256-bit token, writes nothing a caller controls, and
 * touches two columns that never affect what is owed. "Viewed 3 times, last on
 * Tuesday" is the single most useful thing to know before chasing a payment.
 */
export async function recordInvoiceView(token: string): Promise<void> {
  try {
    const id = await resolveInvoiceIdByPublicToken(token);
    if (!id) return;
    await db
      .update(invoices)
      .set({
        publicViewCount: sql`${invoices.publicViewCount} + 1`,
        publicLastViewedAt: new Date(),
      })
      .where(eq(invoices.id, id));
  } catch (err) {
    // Telemetry must never break the client's view of their own invoice.
    console.error("recordInvoiceView failed", err);
  }
}
