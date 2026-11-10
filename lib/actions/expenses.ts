"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  engagements,
  expenseReceipts,
  expenses,
  invoices,
} from "@/lib/db/schema/invoicing";
import { verifyDeclaredImageType } from "@/lib/upload-signature";
import {
  expenseInputSchema,
  MAX_RECEIPTS_PER_EXPENSE,
  receiptUploadSchema,
  type ExpenseInput,
} from "@/lib/validators/expense";

/**
 * Reimbursable expenses and their receipts.
 *
 * Receipts reuse the base64-in-Postgres pattern from lead_attachments rather
 * than site_media: site_media is served by the deliberately PUBLIC /api/media
 * route, and a client's hotel receipt must not be publishable. Images are
 * downscaled client-side by lib/image-downscale.ts before they ever reach here.
 *
 * Like time entries, an expense already on an invoice is frozen: the invoice
 * carries a snapshot, so editing the source would only make the ledger disagree
 * with the document.
 */

export type ExpenseActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

async function revalidateForEngagement(engagementId: string) {
  try {
    const [row] = await db
      .select({ clientId: engagements.clientId })
      .from(engagements)
      .where(eq(engagements.id, engagementId))
      .limit(1);
    revalidatePath("/admin/clients");
    revalidatePath("/admin/invoices");
    if (row) {
      revalidatePath(`/admin/clients/${row.clientId}`);
      revalidatePath(`/admin/clients/${row.clientId}/engagements/${engagementId}`);
    }
  } catch (err) {
    console.error("revalidateForEngagement failed", err);
  }
}

function parse(input: unknown): ExpenseActionResult | ExpenseInput {
  const parsed = expenseInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }
  return parsed.data;
}

async function billedOnInvoiceNumber(expenseId: string): Promise<string | null> {
  const [row] = await db
    .select({ number: invoices.number, invoiceId: expenses.invoiceId })
    .from(expenses)
    .leftJoin(invoices, eq(expenses.invoiceId, invoices.id))
    .where(eq(expenses.id, expenseId))
    .limit(1);
  if (!row?.invoiceId) return null;
  return row.number ?? "a draft invoice";
}

export async function createExpense(input: unknown): Promise<ExpenseActionResult> {
  await requireSession();
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  const { receipts, ...row } = parsed;

  // SEC-001: verify the bytes match the declared type before storing. Unlike a
  // lead photo, a receipt is REFUSED rather than dropped - an expense whose
  // receipt silently vanished is a financial record that disagrees with its own
  // evidence, and the operator should find out at the moment they can still fix
  // it rather than at invoice time.
  const badReceipt = receipts.find(
    (r) => !verifyDeclaredImageType(r.dataBase64, r.contentType).ok,
  );
  if (badReceipt) {
    return {
      ok: false as const,
      error: `"${badReceipt.filename}" isn't a JPG, PNG, or WebP image. Nothing was saved.`,
    };
  }

  try {
    const id = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(expenses)
        .values(row)
        .returning({ id: expenses.id });
      const expenseId = created!.id;
      if (receipts.length > 0) {
        await tx.insert(expenseReceipts).values(
          receipts.map((r) => ({
            expenseId,
            filename: r.filename,
            contentType: r.contentType,
            byteSize: r.byteSize,
            dataBase64: r.dataBase64,
          })),
        );
      }
      return expenseId;
    });
    await revalidateForEngagement(row.engagementId);
    return { ok: true, id };
  } catch (err) {
    console.error("createExpense failed", err);
    return { ok: false, error: "Couldn't save that expense. Nothing was written." };
  }
}

export async function updateExpense(
  id: string,
  input: unknown,
): Promise<ExpenseActionResult> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, error: "Invalid id." };
  }
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  try {
    const billed = await billedOnInvoiceNumber(id);
    if (billed) {
      return {
        ok: false,
        error: `This expense is already on invoice ${billed} and can no longer be edited.`,
      };
    }
    // Receipts are managed separately (addExpenseReceipt / deleteExpenseReceipt)
    // so an edit never silently drops the ones already attached.
    await db
      .update(expenses)
      .set({
        engagementId: parsed.engagementId,
        expenseDate: parsed.expenseDate,
        description: parsed.description,
        vendor: parsed.vendor ?? null,
        amountCents: parsed.amountCents,
        markupApplies: parsed.markupApplies,
        billable: parsed.billable,
        updatedAt: new Date(),
      })
      /**
       * `invoice_id IS NULL` is the guard, not the read above.
       *
       * `billedOnInvoiceNumber` runs on its own round trip, so an invoice build
       * can claim this expense between the check and this write. An expense is
       * worse than a time entry here: `markupApplies` and `amountCents` both
       * feed the markup base, so an edit landing on a billed expense leaves the
       * record disagreeing with a document that has already priced it.
       */
      .where(and(eq(expenses.id, id), isNull(expenses.invoiceId)));

    const stillFree = await billedOnInvoiceNumber(id);
    if (stillFree) {
      return {
        ok: false,
        error: `This expense was added to invoice ${stillFree} while you were editing it, so it can no longer be edited.`,
      };
    }

    await revalidateForEngagement(parsed.engagementId);
    return { ok: true, id };
  } catch (err) {
    console.error("updateExpense failed", err);
    return { ok: false, error: "Couldn't update that expense. Try again." };
  }
}

export async function deleteExpense(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    const billed = await billedOnInvoiceNumber(id);
    if (billed) {
      return {
        ok: false,
        error: `This expense is already on invoice ${billed} and can no longer be deleted.`,
      };
    }
    // Same race, same remedy as updateExpense.
    const [row] = await db
      .delete(expenses)
      .where(and(eq(expenses.id, id), isNull(expenses.invoiceId)))
      .returning({ engagementId: expenses.engagementId });

    if (!row) {
      const nowBilled = await billedOnInvoiceNumber(id);
      if (nowBilled) {
        return {
          ok: false,
          error: `This expense was added to invoice ${nowBilled} while you were looking at it, so it can no longer be deleted.`,
        };
      }
      return { ok: true }; // already gone; deleting twice is not an error
    }

    await revalidateForEngagement(row.engagementId);
    return { ok: true };
  } catch (err) {
    console.error("deleteExpense failed", err);
    return { ok: false, error: "Couldn't delete that expense." };
  }
}

export async function addExpenseReceipt(
  expenseId: string,
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(expenseId).success) {
    return { ok: false, error: "Invalid id." };
  }
  const parsed = receiptUploadSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "That file wasn't accepted." };
  }

  // SEC-001. This is the SECOND receipt write path, and the first version of
  // this fix missed it: createExpense was verified and this was not, so the
  // "attach a receipt to an existing expense" flow stored unverified bytes.
  // Guarding the module was not the same as guarding the paths - the same shape
  // as the jurisdiction gate, where createTimeEntry was the path that mattered.
  if (!verifyDeclaredImageType(parsed.data.dataBase64, parsed.data.contentType).ok) {
    return { ok: false, error: "That file isn't a JPG, PNG, or WebP image." };
  }

  try {
    const [expense] = await db
      .select({ engagementId: expenses.engagementId })
      .from(expenses)
      .where(eq(expenses.id, expenseId))
      .limit(1);
    if (!expense) return { ok: false, error: "That expense no longer exists." };

    const existing = await db
      .select({ id: expenseReceipts.id })
      .from(expenseReceipts)
      .where(eq(expenseReceipts.expenseId, expenseId));
    if (existing.length >= MAX_RECEIPTS_PER_EXPENSE) {
      return {
        ok: false,
        error: `That expense already has ${MAX_RECEIPTS_PER_EXPENSE} receipts.`,
      };
    }

    await db.insert(expenseReceipts).values({ expenseId, ...parsed.data });
    await revalidateForEngagement(expense.engagementId);
    return { ok: true };
  } catch (err) {
    console.error("addExpenseReceipt failed", err);
    return { ok: false, error: "Couldn't attach that receipt." };
  }
}

export async function deleteExpenseReceipt(
  receiptId: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(receiptId).success) return { ok: false };
  try {
    const [receipt] = await db
      .select({ expenseId: expenseReceipts.expenseId })
      .from(expenseReceipts)
      .where(eq(expenseReceipts.id, receiptId))
      .limit(1);
    if (!receipt) return { ok: true };

    const [expense] = await db
      .select({ engagementId: expenses.engagementId })
      .from(expenses)
      .where(eq(expenses.id, receipt.expenseId))
      .limit(1);

    await db.delete(expenseReceipts).where(eq(expenseReceipts.id, receiptId));
    if (expense) await revalidateForEngagement(expense.engagementId);
    return { ok: true };
  } catch (err) {
    console.error("deleteExpenseReceipt failed", err);
    return { ok: false, error: "Couldn't remove that receipt." };
  }
}
