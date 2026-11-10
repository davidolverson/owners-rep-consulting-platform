import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";

import { db } from "@/lib/db";
import { clients, engagements, timeEntries } from "@/lib/db/schema/invoicing";
import type { TimeEntrySource } from "@/lib/invoicing/math";

export type BilledState = "all" | "unbilled" | "billed";

export async function listTimeEntries(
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
    if (opts.engagementId) clauses.push(eq(timeEntries.engagementId, opts.engagementId));
    if (opts.clientId) clauses.push(eq(engagements.clientId, opts.clientId));
    if (opts.from) clauses.push(sql`${timeEntries.workDate} >= ${opts.from}`);
    if (opts.to) clauses.push(sql`${timeEntries.workDate} <= ${opts.to}`);
    if (opts.billedState === "unbilled") clauses.push(sql`${timeEntries.invoiceId} is null`);
    if (opts.billedState === "billed") clauses.push(sql`${timeEntries.invoiceId} is not null`);

    return await db
      .select({
        id: timeEntries.id,
        engagementId: timeEntries.engagementId,
        engagementTitle: engagements.title,
        clientId: engagements.clientId,
        workDate: timeEntries.workDate,
        hoursHundredths: timeEntries.hoursHundredths,
        description: timeEntries.description,
        rateCentsOverride: timeEntries.rateCentsOverride,
        engagementHourlyRateCents: engagements.hourlyRateCents,
        billable: timeEntries.billable,
        invoiceId: timeEntries.invoiceId,
        invoicedAt: timeEntries.invoicedAt,
      })
      .from(timeEntries)
      .innerJoin(engagements, eq(timeEntries.engagementId, engagements.id))
      .where(clauses.length ? and(...clauses) : undefined)
      .orderBy(desc(timeEntries.workDate), asc(timeEntries.id))
      .limit(opts.limit ?? 500);
  } catch (err) {
    console.error("[listTimeEntries] failed", err);
    return [];
  }
}

/**
 * The invoice builder's core read: every billable, un-invoiced entry across all
 * of a client's engagements. Shaped as TimeEntrySource so it feeds
 * buildInvoiceLines() with no adapter in between.
 *
 * Hits the partial `time_entries_unbilled_idx`, which is why the unbilled
 * predicate is spelled the same way the index's WHERE clause is.
 */
export async function getUnbilledTimeEntries(
  clientId: string,
): Promise<TimeEntrySource[]> {
  try {
    return await db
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
          eq(engagements.clientId, clientId),
          eq(timeEntries.billable, true),
          sql`${timeEntries.invoiceId} is null`,
        ),
      )
      .orderBy(asc(engagements.title), asc(timeEntries.workDate));
  } catch (err) {
    console.error("[getUnbilledTimeEntries] failed", err);
    return [];
  }
}

export async function getTimeEntry(id: string) {
  try {
    const [row] = await db
      .select()
      .from(timeEntries)
      .where(eq(timeEntries.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getTimeEntry] failed", err);
    return null;
  }
}

/** Client picker: who has unbilled work waiting. */
export async function clientsWithUnbilledWork() {
  try {
    return await db
      .select({
        clientId: clients.id,
        clientName: clients.displayName,
        entryCount: sql<string>`count(*)`,
        hoursHundredths: sql<string>`coalesce(sum(${timeEntries.hoursHundredths}), 0)`,
      })
      .from(timeEntries)
      .innerJoin(engagements, eq(timeEntries.engagementId, engagements.id))
      .innerJoin(clients, eq(engagements.clientId, clients.id))
      .where(
        and(eq(timeEntries.billable, true), sql`${timeEntries.invoiceId} is null`),
      )
      .groupBy(clients.id, clients.displayName)
      .orderBy(asc(clients.displayName));
  } catch (err) {
    console.error("[clientsWithUnbilledWork] failed", err);
    return [];
  }
}
