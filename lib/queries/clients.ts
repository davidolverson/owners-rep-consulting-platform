import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  clients,
  engagements,
  expenses,
  invoices,
  timeEntries,
} from "@/lib/db/schema/invoicing";

/**
 * Consulting clients.
 *
 * Every function that a page renders wraps its body in try/catch and returns
 * []/null on failure, matching lib/queries/testimonials.ts. The stated reason
 * holds here too: during the window between a deploy and `npm run db:migrate`
 * the tables do not exist yet, and an admin page that white-screens is worse
 * than one that says "no clients yet".
 *
 * The cost of that choice, written down so nobody is surprised by it: A MISSING
 * MIGRATION LOOKS EXACTLY LIKE AN EMPTY TABLE. If the invoice admin says "no
 * invoices yet" on a database that should have some, check `db:migrate` before
 * checking anything else, and check the container logs for the [getX] failed line.
 */

export type ClientListOptions = {
  includeArchived?: boolean;
  search?: string;
  limit?: number;
};

export async function listClients(opts: ClientListOptions = {}) {
  try {
    const clauses: SQL[] = [];
    if (!opts.includeArchived) clauses.push(eq(clients.archived, false));

    const q = opts.search?.trim();
    if (q) {
      const like = `%${q}%`;
      const search = or(
        ilike(clients.displayName, like),
        ilike(clients.contactName, like),
        ilike(clients.companyName, like),
        ilike(clients.email, like),
      );
      if (search) clauses.push(search);
    }

    return await db
      .select()
      .from(clients)
      .where(clauses.length ? and(...clauses) : undefined)
      .orderBy(asc(clients.archived), asc(clients.displayName))
      .limit(opts.limit ?? 200);
  } catch (err) {
    console.error("[listClients] failed", err);
    return [];
  }
}

export async function getClient(id: string) {
  try {
    const [row] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getClient] failed", err);
    return null;
  }
}

export async function getClientWithEngagements(id: string) {
  try {
    const client = await getClient(id);
    if (!client) return null;
    const rows = await db
      .select()
      .from(engagements)
      .where(eq(engagements.clientId, id))
      .orderBy(asc(engagements.status), asc(engagements.title));
    return { client, engagements: rows };
  } catch (err) {
    console.error("[getClientWithEngagements] failed", err);
    return null;
  }
}

export type ClientBillingSummary = {
  unbilledHoursHundredths: number;
  unbilledExpenseCents: number;
  outstandingCents: number;
};

/**
 * The three numbers that make the client list useful rather than a phone book:
 * hours logged but not invoiced, expenses logged but not invoiced, and money
 * invoiced but not received.
 *
 * Postgres returns sum() over an integer column as a bigint, which postgres-js
 * hands back as a STRING. Number() here is mandatory, not cosmetic.
 */
export async function clientBillingSummary(
  clientId: string,
): Promise<ClientBillingSummary> {
  const empty: ClientBillingSummary = {
    unbilledHoursHundredths: 0,
    unbilledExpenseCents: 0,
    outstandingCents: 0,
  };
  try {
    const [hours] = await db
      .select({
        total: sql<string>`coalesce(sum(${timeEntries.hoursHundredths}), 0)`,
      })
      .from(timeEntries)
      .innerJoin(engagements, eq(timeEntries.engagementId, engagements.id))
      .where(
        and(
          eq(engagements.clientId, clientId),
          eq(timeEntries.billable, true),
          sql`${timeEntries.invoiceId} is null`,
        ),
      );

    const [expenseTotal] = await db
      .select({
        total: sql<string>`coalesce(sum(${expenses.amountCents}), 0)`,
      })
      .from(expenses)
      .innerJoin(engagements, eq(expenses.engagementId, engagements.id))
      .where(
        and(
          eq(engagements.clientId, clientId),
          eq(expenses.billable, true),
          sql`${expenses.invoiceId} is null`,
        ),
      );

    const [outstanding] = await db
      .select({
        total: sql<string>`coalesce(sum(${invoices.totalCents} - ${invoices.amountPaidCents}), 0)`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.clientId, clientId),
          sql`${invoices.status} in ('issued', 'partially_paid')`,
        ),
      );

    return {
      unbilledHoursHundredths: Number(hours?.total ?? 0),
      unbilledExpenseCents: Number(expenseTotal?.total ?? 0),
      outstandingCents: Number(outstanding?.total ?? 0),
    };
  } catch (err) {
    console.error("[clientBillingSummary] failed", err);
    return empty;
  }
}

/** Most recent invoices for one client, for the client detail page. */
export async function listClientInvoices(clientId: string, limit = 50) {
  try {
    return await db
      .select({
        id: invoices.id,
        number: invoices.number,
        numberSeq: invoices.numberSeq,
        status: invoices.status,
        title: invoices.title,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        totalCents: invoices.totalCents,
        amountPaidCents: invoices.amountPaidCents,
      })
      .from(invoices)
      .where(eq(invoices.clientId, clientId))
      .orderBy(desc(invoices.numberSeq), desc(invoices.createdAt))
      .limit(limit);
  } catch (err) {
    console.error("[listClientInvoices] failed", err);
    return [];
  }
}
