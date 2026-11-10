import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  engagements,
  expenseReceipts,
  expenses,
} from "@/lib/db/schema/invoicing";
import type { ExpenseSource } from "@/lib/invoicing/math";

import type { BilledState } from "./time-entries";

export async function listExpenses(
  opts: {
    engagementId?: string;
    clientId?: string;
    from?: string;
    to?: string;
    billedState?: BilledState;
    limit?: number;
  } = {},
) {
  try {
    const clauses: SQL[] = [];
    if (opts.engagementId) clauses.push(eq(expenses.engagementId, opts.engagementId));
    if (opts.clientId) clauses.push(eq(engagements.clientId, opts.clientId));
    if (opts.from) clauses.push(sql`${expenses.expenseDate} >= ${opts.from}`);
    if (opts.to) clauses.push(sql`${expenses.expenseDate} <= ${opts.to}`);
    if (opts.billedState === "unbilled") clauses.push(sql`${expenses.invoiceId} is null`);
    if (opts.billedState === "billed") clauses.push(sql`${expenses.invoiceId} is not null`);

    return await db
      .select({
        id: expenses.id,
        engagementId: expenses.engagementId,
        engagementTitle: engagements.title,
        clientId: engagements.clientId,
        expenseDate: expenses.expenseDate,
        description: expenses.description,
        vendor: expenses.vendor,
        amountCents: expenses.amountCents,
        markupApplies: expenses.markupApplies,
        billable: expenses.billable,
        invoiceId: expenses.invoiceId,
        invoicedAt: expenses.invoicedAt,
        receiptCount: sql<string>`(select count(*) from ${expenseReceipts} where ${expenseReceipts.expenseId} = ${expenses.id})`,
      })
      .from(expenses)
      .innerJoin(engagements, eq(expenses.engagementId, engagements.id))
      .where(clauses.length ? and(...clauses) : undefined)
      .orderBy(desc(expenses.expenseDate), asc(expenses.id))
      .limit(opts.limit ?? 500);
  } catch (err) {
    console.error("[listExpenses] failed", err);
    return [];
  }
}

/**
 * Shaped as ExpenseSource so it feeds buildInvoiceLines() directly. Hits the
 * partial `expenses_unbilled_idx`.
 */
export async function getUnbilledExpenses(
  clientId: string,
): Promise<ExpenseSource[]> {
  try {
    return await db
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
          eq(engagements.clientId, clientId),
          eq(expenses.billable, true),
          sql`${expenses.invoiceId} is null`,
        ),
      )
      .orderBy(asc(expenses.expenseDate), asc(expenses.id));
  } catch (err) {
    console.error("[getUnbilledExpenses] failed", err);
    return [];
  }
}

export async function getExpense(id: string) {
  try {
    const [row] = await db
      .select()
      .from(expenses)
      .where(eq(expenses.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getExpense] failed", err);
    return null;
  }
}

/**
 * Receipt METADATA only. The bytes deliberately never appear here: a listing
 * query that selected data_base64 would push megabytes into an RSC payload on
 * every render.
 */
export async function getExpenseReceipts(expenseId: string) {
  try {
    return await db
      .select({
        id: expenseReceipts.id,
        expenseId: expenseReceipts.expenseId,
        filename: expenseReceipts.filename,
        contentType: expenseReceipts.contentType,
        byteSize: expenseReceipts.byteSize,
        createdAt: expenseReceipts.createdAt,
      })
      .from(expenseReceipts)
      .where(eq(expenseReceipts.expenseId, expenseId))
      .orderBy(asc(expenseReceipts.createdAt));
  } catch (err) {
    console.error("[getExpenseReceipts] failed", err);
    return [];
  }
}

/**
 * The ONLY function that selects the receipt bytes. Used by the serving route
 * handler and nothing else - a route handler is legitimate here under the
 * Server-Actions-for-writes rule because it serves bytes, which a Server Action
 * cannot do.
 */
export async function getReceiptBytes(id: string) {
  try {
    const [row] = await db
      .select()
      .from(expenseReceipts)
      .where(eq(expenseReceipts.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getReceiptBytes] failed", err);
    return null;
  }
}
