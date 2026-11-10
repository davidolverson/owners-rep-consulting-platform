import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  clients,
  invoiceLineItems,
  invoicePayments,
  invoices,
} from "@/lib/db/schema/invoicing";
import { todayIso } from "@/lib/invoicing/dates";
import {
  INVOICE_STATUSES,
  type InvoiceStatus,
  isOverdue,
} from "@/lib/invoicing/status";
import { isWellFormedToken, tokensMatch } from "@/lib/invoicing/token";

export { INVOICE_STATUSES };

export function isInvoiceStatusParam(
  value: string | null | undefined,
): value is InvoiceStatus {
  return !!value && (INVOICE_STATUSES as readonly string[]).includes(value);
}

// ---- Admin reads -----------------------------------------------------------

export type InvoiceListOptions = {
  status?: InvoiceStatus;
  clientId?: string;
  overdueOnly?: boolean;
  search?: string;
  limit?: number;
};

/**
 * `overdue` is computed in TypeScript from todayIso() rather than in SQL, so the
 * admin list, the badge component and the client's own page all share ONE
 * definition (lib/invoicing/status.ts). A second definition in SQL is a second
 * thing to keep in step.
 */
export async function listInvoices(opts: InvoiceListOptions = {}) {
  try {
    const clauses: SQL[] = [];
    if (opts.status) clauses.push(eq(invoices.status, opts.status));
    if (opts.clientId) clauses.push(eq(invoices.clientId, opts.clientId));

    const q = opts.search?.trim();
    if (q) {
      const like = `%${q}%`;
      const search = or(
        ilike(invoices.number, like),
        ilike(invoices.title, like),
        ilike(clients.displayName, like),
        ilike(clients.contactName, like),
      );
      if (search) clauses.push(search);
    }

    const rows = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        numberSeq: invoices.numberSeq,
        status: invoices.status,
        title: invoices.title,
        clientId: invoices.clientId,
        clientName: clients.displayName,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        totalCents: invoices.totalCents,
        amountPaidCents: invoices.amountPaidCents,
        sentAt: invoices.sentAt,
        createdAt: invoices.createdAt,
      })
      .from(invoices)
      .innerJoin(clients, eq(invoices.clientId, clients.id))
      .where(clauses.length ? and(...clauses) : undefined)
      // Drafts (number_seq NULL) sort first, then newest number down.
      .orderBy(sql`${invoices.numberSeq} desc nulls first`, desc(invoices.createdAt))
      .limit(opts.limit ?? 200);

    const today = todayIso();
    const decorated = rows.map((row) => ({
      ...row,
      overdue: isOverdue({ status: row.status, dueDate: row.dueDate }, today),
      balanceDueCents: row.totalCents - row.amountPaidCents,
    }));

    return opts.overdueOnly ? decorated.filter((r) => r.overdue) : decorated;
  } catch (err) {
    console.error("[listInvoices] failed", err);
    return [];
  }
}

export async function getInvoiceForAdmin(id: string) {
  try {
    const [head] = await db
      .select({ invoice: invoices, client: clients })
      .from(invoices)
      .innerJoin(clients, eq(invoices.clientId, clients.id))
      .where(eq(invoices.id, id))
      .limit(1);
    if (!head) return null;

    const [lines, payments] = await Promise.all([
      db
        .select()
        .from(invoiceLineItems)
        .where(eq(invoiceLineItems.invoiceId, id))
        .orderBy(
          asc(invoiceLineItems.sortOrder),
          asc(invoiceLineItems.createdAt),
          asc(invoiceLineItems.id),
        ),
      db
        .select()
        .from(invoicePayments)
        .where(eq(invoicePayments.invoiceId, id))
        .orderBy(asc(invoicePayments.receivedDate), asc(invoicePayments.createdAt)),
    ]);

    return { ...head, lines, payments };
  } catch (err) {
    console.error("[getInvoiceForAdmin] failed", err);
    return null;
  }
}

export async function invoiceCountsByStatus() {
  const counts: Record<InvoiceStatus, number> = {
    draft: 0,
    issued: 0,
    partially_paid: 0,
    paid: 0,
    void: 0,
  };
  try {
    const rows = await db
      .select({ status: invoices.status, n: sql<string>`count(*)` })
      .from(invoices)
      .groupBy(invoices.status);
    for (const row of rows) counts[row.status] = Number(row.n);
    return counts;
  } catch (err) {
    console.error("[invoiceCountsByStatus] failed", err);
    return counts;
  }
}

// ---- The public view -------------------------------------------------------

/**
 * What a client is allowed to see. NO ID FIELDS OF ANY KIND: not the invoice id,
 * not the client id, not an engagement id, not a line-item id, not a source
 * entry id, not number_seq, not internal_notes, not the view telemetry, not the
 * token itself.
 */
export type PublicInvoiceLine = {
  sortOrder: number;
  kind: "labor" | "expense" | "markup" | "discount" | "adjustment";
  groupKey: string;
  groupLabel: string;
  lineDate: string | null;
  description: string;
  quantityHundredths: number;
  unitLabel: string;
  unitRateCents: number;
  amountCents: number;
};

export type PublicInvoicePayment = {
  receivedDate: string;
  amountCents: number;
  method: string;
  reference: string | null;
};

export type PublicInvoiceView = {
  number: string;
  status: InvoiceStatus;
  title: string;
  issueDate: string | null;
  dueDate: string | null;
  termsNetDays: number;
  currency: string;
  notes: string | null;
  paymentInstructions: string;
  payToName: string | null;
  payUrl: string | null;
  billToContactName: string | null;
  billToCompany: string | null;
  billToStreetLine1: string | null;
  billToStreetLine2: string | null;
  billToCity: string | null;
  billToState: string | null;
  billToPostalCode: string | null;
  billToCountry: string | null;
  billToEmail: string | null;
  fromName: string;
  fromStreet: string | null;
  fromCityLine: string | null;
  fromEmail: string | null;
  fromPhone: string | null;
  laborSubtotalCents: number;
  expenseSubtotalCents: number;
  markupBaseCents: number;
  markupBps: number;
  markupCents: number;
  discountCents: number;
  adjustmentCents: number;
  subtotalCents: number;
  totalCents: number;
  amountPaidCents: number;
  balanceDueCents: number;
  laborHoursHundredths: number;
  overdue: boolean;
  lines: PublicInvoiceLine[];
  payments: PublicInvoicePayment[];
};

/**
 * The only unauthenticated read of client data in the app.
 *
 * Five properties, in order:
 *   1. Shape-gate BEFORE touching the database, so a probe cannot even generate
 *      query load.
 *   2. An EXPLICIT COLUMN PROJECTION, never select(). This is the part that
 *      matters most: a whole-row select would leak the next column anyone adds
 *      to `invoices` - internal notes, a cost basis, a lead id - the moment it
 *      lands, with no code change and no review signal. An explicit projection
 *      fails CLOSED: a new column is invisible until someone deliberately adds
 *      it here.
 *   3. Only issued / partially_paid / paid rows with a non-null token.
 *   4. A constant-time re-compare of the fetched token.
 *   5. null for every failure mode, so the page can render an identical 404 for
 *      "malformed", "unknown", "revoked", "draft" and "void". A 403 would tell a
 *      prober that this particular token used to exist.
 */
/**
 * "We could not read the database", as distinct from "there is no such
 * invoice". Fixes DEGRADE-002: those two were the same `null` and therefore the
 * same 404, so an outage told a paying client their invoice did not exist.
 *
 * A unique symbol rather than a string or a boolean flag so it cannot be
 * confused with a real value or forgotten in a truthiness check - `if (!invoice)`
 * would still catch it, which is why the page tests for it FIRST.
 */
export const INVOICE_UNAVAILABLE = Symbol("invoice-read-unavailable");

export type PublicInvoiceLookup =
  | PublicInvoiceView
  | null
  | typeof INVOICE_UNAVAILABLE;

export async function getInvoiceByPublicToken(
  token: string,
): Promise<PublicInvoiceLookup> {
  if (!isWellFormedToken(token)) return null;
  try {
    const [row] = await db
      .select({
        id: invoices.id,
        publicToken: invoices.publicToken,
        number: invoices.number,
        status: invoices.status,
        title: invoices.title,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        termsNetDays: invoices.termsNetDays,
        currency: invoices.currency,
        notes: invoices.notes,
        paymentInstructions: invoices.paymentInstructions,
        payToName: invoices.payToName,
        payUrl: invoices.payUrl,
        billToContactName: invoices.billToContactName,
        billToCompany: invoices.billToCompany,
        billToStreetLine1: invoices.billToStreetLine1,
        billToStreetLine2: invoices.billToStreetLine2,
        billToCity: invoices.billToCity,
        billToState: invoices.billToState,
        billToPostalCode: invoices.billToPostalCode,
        billToCountry: invoices.billToCountry,
        billToEmail: invoices.billToEmail,
        fromName: invoices.fromName,
        fromStreet: invoices.fromStreet,
        fromCityLine: invoices.fromCityLine,
        fromEmail: invoices.fromEmail,
        fromPhone: invoices.fromPhone,
        laborSubtotalCents: invoices.laborSubtotalCents,
        expenseSubtotalCents: invoices.expenseSubtotalCents,
        markupBaseCents: invoices.markupBaseCents,
        markupBps: invoices.markupBps,
        markupCents: invoices.markupCents,
        discountCents: invoices.discountCents,
        adjustmentCents: invoices.adjustmentCents,
        subtotalCents: invoices.subtotalCents,
        totalCents: invoices.totalCents,
        amountPaidCents: invoices.amountPaidCents,
        laborHoursHundredths: invoices.laborHoursHundredths,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.publicToken, token),
          sql`${invoices.status} in ('issued', 'partially_paid', 'paid')`,
        ),
      )
      .limit(1);

    if (!row || !row.publicToken || !tokensMatch(row.publicToken, token)) {
      return null;
    }
    // A row that reached here always has a number: only issue() sets the token,
    // and it burns the number in the same transaction. Belt and braces anyway.
    if (!row.number) return null;

    const [lineRows, paymentRows] = await Promise.all([
      db
        .select({
          sortOrder: invoiceLineItems.sortOrder,
          kind: invoiceLineItems.kind,
          groupKey: invoiceLineItems.groupKey,
          groupLabel: invoiceLineItems.groupLabel,
          lineDate: invoiceLineItems.lineDate,
          description: invoiceLineItems.description,
          quantityHundredths: invoiceLineItems.quantityHundredths,
          unitLabel: invoiceLineItems.unitLabel,
          unitRateCents: invoiceLineItems.unitRateCents,
          amountCents: invoiceLineItems.amountCents,
        })
        .from(invoiceLineItems)
        .where(eq(invoiceLineItems.invoiceId, row.id))
        .orderBy(asc(invoiceLineItems.sortOrder), asc(invoiceLineItems.createdAt)),
      db
        .select({
          receivedDate: invoicePayments.receivedDate,
          amountCents: invoicePayments.amountCents,
          method: invoicePayments.method,
          reference: invoicePayments.reference,
        })
        .from(invoicePayments)
        .where(eq(invoicePayments.invoiceId, row.id))
        .orderBy(asc(invoicePayments.receivedDate)),
    ]);

    return {
      number: row.number,
      status: row.status,
      title: row.title,
      issueDate: row.issueDate,
      dueDate: row.dueDate,
      termsNetDays: row.termsNetDays,
      currency: row.currency,
      notes: row.notes,
      paymentInstructions: row.paymentInstructions,
      payToName: row.payToName,
      payUrl: row.payUrl,
      billToContactName: row.billToContactName,
      billToCompany: row.billToCompany,
      billToStreetLine1: row.billToStreetLine1,
      billToStreetLine2: row.billToStreetLine2,
      billToCity: row.billToCity,
      billToState: row.billToState,
      billToPostalCode: row.billToPostalCode,
      billToCountry: row.billToCountry,
      billToEmail: row.billToEmail,
      fromName: row.fromName,
      fromStreet: row.fromStreet,
      fromCityLine: row.fromCityLine,
      fromEmail: row.fromEmail,
      fromPhone: row.fromPhone,
      laborSubtotalCents: row.laborSubtotalCents,
      expenseSubtotalCents: row.expenseSubtotalCents,
      markupBaseCents: row.markupBaseCents,
      markupBps: row.markupBps,
      markupCents: row.markupCents,
      discountCents: row.discountCents,
      adjustmentCents: row.adjustmentCents,
      subtotalCents: row.subtotalCents,
      totalCents: row.totalCents,
      amountPaidCents: row.amountPaidCents,
      balanceDueCents: row.totalCents - row.amountPaidCents,
      laborHoursHundredths: row.laborHoursHundredths,
      overdue: isOverdue({ status: row.status, dueDate: row.dueDate }, todayIso()),
      lines: lineRows,
      payments: paymentRows,
    };
  } catch (err) {
    // DEGRADE-002 (REVIEW-NOTE). This used to `return null`,
    // which the page turned into the same 404 as an unknown or revoked token -
    // so during a database outage a client holding a perfectly good link was
    // told their invoice does not exist.
    //
    // The indistinguishable-404 property is NOT weakened by separating this
    // out. That property is "a prober cannot tell whether THIS token exists",
    // and a read failure is identical for every token, valid or not. It carries
    // no information about any particular value.
    console.error("[getInvoiceByPublicToken] failed", err);
    return INVOICE_UNAVAILABLE;
  }
}

/**
 * Resolves a public token to the invoice ID, for the view-telemetry write and
 * for token-scoped receipt serving. Deliberately separate from the view read so
 * the view type can stay id-free.
 */
export async function resolveInvoiceIdByPublicToken(
  token: string,
): Promise<string | null> {
  if (!isWellFormedToken(token)) return null;
  try {
    const [row] = await db
      .select({ id: invoices.id, publicToken: invoices.publicToken })
      .from(invoices)
      .where(
        and(
          eq(invoices.publicToken, token),
          sql`${invoices.status} in ('issued', 'partially_paid', 'paid')`,
        ),
      )
      .limit(1);
    if (!row || !row.publicToken || !tokensMatch(row.publicToken, token)) return null;
    return row.id;
  } catch (err) {
    console.error("[resolveInvoiceIdByPublicToken] failed", err);
    return null;
  }
}
