import { and, asc, desc, eq, type SQL } from "drizzle-orm";


import { db } from "@/lib/db";
import { clients, engagements, expenses, timeEntries } from "@/lib/db/schema/invoicing";
import type { EngagementStatus } from "@/lib/validators/engagement";

const ALL_ENGAGEMENT_STATUSES: EngagementStatus[] = [
  "active",
  "on_hold",
  "completed",
  "archived",
];

export function isEngagementStatus(
  value: string | null | undefined,
): value is EngagementStatus {
  return !!value && ALL_ENGAGEMENT_STATUSES.includes(value as EngagementStatus);
}

export async function listEngagements(
  opts: { clientId?: string; status?: EngagementStatus; limit?: number } = {},
) {
  try {
    const clauses: SQL[] = [];
    if (opts.clientId) clauses.push(eq(engagements.clientId, opts.clientId));
    if (opts.status) clauses.push(eq(engagements.status, opts.status));

    return await db
      .select({
        id: engagements.id,
        clientId: engagements.clientId,
        clientName: clients.displayName,
        title: engagements.title,
        code: engagements.code,
        status: engagements.status,
        hourlyRateCents: engagements.hourlyRateCents,
        expenseMarkupBps: engagements.expenseMarkupBps,
        defaultTermsNetDays: engagements.defaultTermsNetDays,
        startDate: engagements.startDate,
        endDate: engagements.endDate,
      })
      .from(engagements)
      .innerJoin(clients, eq(engagements.clientId, clients.id))
      .where(clauses.length ? and(...clauses) : undefined)
      .orderBy(asc(engagements.status), asc(engagements.title))
      .limit(opts.limit ?? 200);
  } catch (err) {
    console.error("[listEngagements] failed", err);
    return [];
  }
}

export async function getEngagement(id: string) {
  try {
    const [row] = await db
      .select({ engagement: engagements, client: clients })
      .from(engagements)
      .innerJoin(clients, eq(engagements.clientId, clients.id))
      .where(eq(engagements.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getEngagement] failed", err);
    return null;
  }
}

/**
 * The authoritative "this engagement belongs to this client" predicate.
 *
 * Fixes SEC-003 (REVIEW-NOTE). The rule used to be written
 * inline at each call site, which meant it was written four times and enforced
 * twice: both `generateMetadata` functions on the engagement routes queried by
 * engagement id alone and returned the title, while only the page bodies
 * checked the parent.
 *
 * ⛔ Do not reintroduce an inline `clientId !== id` check at a call site. The
 * point of this function is that there is ONE predicate. A second copy is how
 * the two got to disagree in the first place, and a metadata path is exactly
 * where a missing copy goes unnoticed, because nothing renders it visibly.
 *
 * Filters in SQL rather than fetching and comparing in JS so the ownership rule
 * is part of the query rather than a decision made after the row is already in
 * hand.
 */
export async function getEngagementForClient(
  clientId: string,
  engagementId: string,
) {
  try {
    const [row] = await db
      .select({ engagement: engagements, client: clients })
      .from(engagements)
      .innerJoin(clients, eq(engagements.clientId, clients.id))
      .where(
        and(eq(engagements.id, engagementId), eq(engagements.clientId, clientId)),
      )
      .limit(1);
    return row ?? null;
  } catch (err) {
    // Fail closed. An unreadable table denies rather than falling through to a
    // render, matching how the authority and jurisdiction gates behave.
    console.error("[getEngagementForClient] failed", err);
    return null;
  }
}

export type LedgerRow = {
  kind: "time" | "expense";
  id: string;
  date: string;
  description: string;
  hoursHundredths: number | null;
  amountCents: number | null;
  billable: boolean;
  invoiceId: string | null;
};

/**
 * The interleaved time + expense ledger for one engagement over a date window.
 * Two queries and a merge rather than a UNION: the shapes differ enough that a
 * UNION would need casts on both sides, and the volume is small.
 */
export async function engagementLedger(
  engagementId: string,
  opts: { from?: string; to?: string } = {},
): Promise<LedgerRow[]> {
  try {
    // The date window is applied after the fetch: both sides are date-only
    // strings that compare lexicographically, the volume per engagement is
    // small, and doing it in one place keeps the two shapes from drifting.
    const [times, costs] = await Promise.all([
      db
        .select()
        .from(timeEntries)
        .where(eq(timeEntries.engagementId, engagementId))
        .orderBy(desc(timeEntries.workDate)),
      db
        .select()
        .from(expenses)
        .where(eq(expenses.engagementId, engagementId))
        .orderBy(desc(expenses.expenseDate)),
    ]);

    const rows: LedgerRow[] = [
      ...times.map<LedgerRow>((t) => ({
        kind: "time",
        id: t.id,
        date: t.workDate,
        description: t.description,
        hoursHundredths: t.hoursHundredths,
        amountCents: null,
        billable: t.billable,
        invoiceId: t.invoiceId,
      })),
      ...costs.map<LedgerRow>((e) => ({
        kind: "expense",
        id: e.id,
        date: e.expenseDate,
        description: e.description,
        hoursHundredths: null,
        amountCents: e.amountCents,
        billable: e.billable,
        invoiceId: e.invoiceId,
      })),
    ];

    const from = opts.from;
    const to = opts.to;
    return rows
      .filter((r) => (!from || r.date >= from) && (!to || r.date <= to))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  } catch (err) {
    console.error("[engagementLedger] failed", err);
    return [];
  }
}
