"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { engagements, invoices, timeEntries } from "@/lib/db/schema/invoicing";
import { refuseTimeEntry } from "@/lib/jurisdiction/require-gate";
import {
  bulkTimeEntrySchema,
  timeEntryInputSchema,
  type TimeEntryInput,
} from "@/lib/validators/time-entry";

/**
 * Logged time.
 *
 * Every mutation refuses when the row is already on an invoice. The reason is
 * the snapshot: editing the entry would NOT change the invoice, so silently
 * allowing it would leave the ledger and the document telling two different
 * stories about what the client owes. Reversing billed work is a credit or
 * adjustment line on a new invoice, not a rewrite of history.
 */

export type TimeEntryActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export type BulkTimeEntryResult =
  | { ok: true; count: number }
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
    // A revalidate miss is a stale page, not a lost write. Never fail the action.
    console.error("revalidateForEngagement failed", err);
  }
}

/** Structural, so this never binds to a Zod internal type name. */
type IssueLike = { readonly path: readonly PropertyKey[]; readonly message: string };

function fieldErrorsFrom(issues: readonly IssueLike[]): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path[0]?.toString() ?? "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fieldErrors;
}

function parse(input: unknown): TimeEntryActionResult | TimeEntryInput {
  const parsed = timeEntryInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  return parsed.data;
}

/** "…is already on invoice AA-1001…", or null when the entry is still free. */
async function billedOnInvoiceNumber(entryId: string): Promise<string | null> {
  const [row] = await db
    .select({ number: invoices.number, invoiceId: timeEntries.invoiceId })
    .from(timeEntries)
    .leftJoin(invoices, eq(timeEntries.invoiceId, invoices.id))
    .where(eq(timeEntries.id, entryId))
    .limit(1);
  if (!row?.invoiceId) return null;
  return row.number ?? "a draft invoice";
}

export async function createTimeEntry(
  input: unknown,
): Promise<TimeEntryActionResult> {
  await requireSession();
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  /**
   * The money path. Engagement status is guarded separately, but this is the
   * one that turns work into an invoice line, and until now it never looked at
   * the engagement at all.
   */
  const refusal = await refuseTimeEntry(parsed.engagementId);
  if (refusal) return { ok: false, error: refusal };

  try {
    const [row] = await db
      .insert(timeEntries)
      .values(parsed)
      .returning({ id: timeEntries.id });
    await revalidateForEngagement(parsed.engagementId);
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("createTimeEntry failed", err);
    return { ok: false, error: "Couldn't save that entry. Try again." };
  }
}

/**
 * The timesheet grid: several days logged in one pass, in one transaction, so a
 * bad row on line 4 does not leave lines 1-3 half-saved.
 */
export async function createTimeEntriesBulk(
  input: unknown,
): Promise<BulkTimeEntryResult> {
  await requireSession();
  const parsed = bulkTimeEntrySchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      // entries.3.hours -> "3.hours", so the grid can highlight the exact cell.
      const key = issue.path.slice(1).join(".") || "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted rows.", fieldErrors };
  }

  const rows = parsed.data.entries;

  /**
   * Every distinct engagement in the batch, checked before any of it is
   * written. Checking inside the transaction row by row would still be correct,
   * but this way a blocked engagement fails the whole submission with one clear
   * message instead of a partial save the operator has to reconstruct.
   */
  for (const engagementId of new Set(rows.map((r) => r.engagementId))) {
    const refusal = await refuseTimeEntry(engagementId);
    if (refusal) return { ok: false, error: refusal };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.insert(timeEntries).values(rows);
    });
    const seen = new Set(rows.map((r) => r.engagementId));
    for (const engagementId of seen) await revalidateForEngagement(engagementId);
    return { ok: true, count: rows.length };
  } catch (err) {
    console.error("createTimeEntriesBulk failed", err);
    return { ok: false, error: "Couldn't save those entries. Nothing was written." };
  }
}

export async function updateTimeEntry(
  id: string,
  input: unknown,
): Promise<TimeEntryActionResult> {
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
        error: `This entry is already on invoice ${billed} and can no longer be edited.`,
      };
    }
    /**
     * The `invoice_id IS NULL` predicate is the guard, not the read above.
     *
     * `billedOnInvoiceNumber` runs on its own round trip, so a concurrent
     * `buildInvoiceFromUnbilled` can attach this entry between the check and
     * this write. Without the predicate the edit lands on work that is now
     * billed: the invoice keeps its snapshotted line (amounts are copied, not
     * joined) while the source entry says something else, and because the entry
     * is now marked billed the difference can never be invoiced. Re-asserting
     * the condition in the WHERE makes the check true at the moment it matters.
     */
    const updated = await db
      .update(timeEntries)
      .set({ ...parsed, updatedAt: new Date() })
      .where(and(eq(timeEntries.id, id), isNull(timeEntries.invoiceId)))
      .returning({ id: timeEntries.id });

    if (updated.length === 0) {
      const nowBilled = await billedOnInvoiceNumber(id);
      return {
        ok: false,
        error: nowBilled
          ? `This entry was added to invoice ${nowBilled} while you were editing it, so it can no longer be edited.`
          : "That entry no longer exists.",
      };
    }

    await revalidateForEngagement(parsed.engagementId);
    return { ok: true, id };
  } catch (err) {
    console.error("updateTimeEntry failed", err);
    return { ok: false, error: "Couldn't update that entry. Try again." };
  }
}

export async function deleteTimeEntry(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    const billed = await billedOnInvoiceNumber(id);
    if (billed) {
      return {
        ok: false,
        error: `This entry is already on invoice ${billed} and can no longer be deleted.`,
      };
    }
    // Same race as updateTimeEntry, same remedy. Deleting a raced entry does
    // not change what the invoice bills - `source_time_entry_id` is ON DELETE
    // SET NULL, so the snapshotted line survives - but it silently destroys the
    // provenance of a line on an issued document, which is the one thing the
    // time log exists to provide.
    const [row] = await db
      .delete(timeEntries)
      .where(and(eq(timeEntries.id, id), isNull(timeEntries.invoiceId)))
      .returning({ engagementId: timeEntries.engagementId });

    if (!row) {
      const nowBilled = await billedOnInvoiceNumber(id);
      if (nowBilled) {
        return {
          ok: false,
          error: `This entry was added to invoice ${nowBilled} while you were looking at it, so it can no longer be deleted.`,
        };
      }
      return { ok: true }; // already gone; deleting twice is not an error
    }

    await revalidateForEngagement(row.engagementId);
    return { ok: true };
  } catch (err) {
    console.error("deleteTimeEntry failed", err);
    return { ok: false, error: "Couldn't delete that entry." };
  }
}
