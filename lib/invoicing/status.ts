import { compareIso, diffDaysIso } from "./dates";

/**
 * The invoice status machine, as data plus pure predicates, so every legal and
 * illegal transition is exhaustively testable without a database.
 *
 * WHY "sent" IS NOT A STATUS
 * Alex can hand a printout to a client in person, email it, then email it
 * again to a second contact. None of that changes what is owed. Modelling
 * sending as a state forces a false ordering (issued-then-sent) that breaks the
 * moment he hands over paper, and it makes "issued nine days ago, never sent" -
 * a genuinely useful admin signal - unrepresentable. It is `sent_at` +
 * `sent_to_email` event columns instead, and an invoice can be re-sent freely.
 *
 * WHY "overdue" IS NOT A STATUS
 * A stored overdue flag is only correct for as long as something keeps flipping
 * it. The best cron is the one that does not exist. Deriving it means the badge
 * is right the microsecond the clock rolls over, in the admin list and on the
 * client's own page, with zero moving parts.
 *
 * WHY NOTHING EVER RETURNS TO DRAFT
 * Once a number is burned and a document is in the client's inbox, un-issuing it
 * means two different pieces of paper both claim to be AA-1001. Corrections are
 * made with a credit or adjustment line on a NEW invoice, which is standard
 * practice and leaves an audit trail. `paid -> partially_paid` exists because
 * checks bounce. `void` is terminal, keeps the number, keeps the payment rows,
 * and revokes the public link, so the trail survives.
 */

export const INVOICE_STATUSES = [
  "draft",
  "issued",
  "partially_paid",
  "paid",
  "void",
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  partially_paid: "Partly paid",
  paid: "Paid",
  void: "Void",
};

export function isInvoiceStatus(
  value: string | null | undefined,
): value is InvoiceStatus {
  return !!value && (INVOICE_STATUSES as readonly string[]).includes(value);
}

export const TRANSITIONS: Readonly<
  Record<InvoiceStatus, readonly InvoiceStatus[]>
> = {
  draft: ["issued", "void"],
  issued: ["partially_paid", "paid", "void"],
  partially_paid: ["paid", "issued", "void"],
  paid: ["partially_paid", "void"],
  void: [],
};

export function canTransition(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: InvoiceStatus, to: InvoiceStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(
      `Illegal invoice transition: ${from} -> ${to}. Allowed from ${from}: ${
        TRANSITIONS[from].join(", ") || "(none - void is terminal)"
      }`,
    );
  }
}

/**
 * Paid state is DERIVED from recorded money, never picked from a dropdown, so
 * "marked paid, nothing received" is unrepresentable.
 *
 * A zero-total invoice never reads as paid off the back of no payments; that
 * would be an accounting lie about a document nobody settled.
 */
export function statusAfterPayment(
  current: InvoiceStatus,
  totalCents: number,
  paidCents: number,
): InvoiceStatus {
  if (current === "draft" || current === "void") {
    throw new Error(`Cannot record a payment against a ${current} invoice.`);
  }
  if (paidCents <= 0) return "issued";
  if (totalCents !== 0 && paidCents >= totalCents) return "paid";
  return "partially_paid";
}

export type OverdueSubject = {
  status: InvoiceStatus;
  dueDate: string | null;
};

/**
 * Same-day is NOT overdue: Net 30 means due at the end of that day.
 * Drafts, voids and paid invoices are never overdue.
 */
export function isOverdue(subject: OverdueSubject, todayIso: string): boolean {
  if (subject.status !== "issued" && subject.status !== "partially_paid") {
    return false;
  }
  if (!subject.dueDate) return false;
  return compareIso(subject.dueDate, todayIso) < 0;
}

/** 0 when due today or not yet due. */
export function daysPastDue(dueDate: string, todayIso: string): number {
  const days = diffDaysIso(dueDate, todayIso);
  return days > 0 ? days : 0;
}

/** Everything financial freezes the moment an invoice leaves draft. */
export function isFrozen(status: InvoiceStatus): boolean {
  return status !== "draft";
}

/**
 * The fields `assertDraft` protects in the actions layer. Documented here so a
 * reviewer can check one list instead of auditing eight actions.
 *
 * Deliberately NOT frozen, because neither prints as a financial term:
 *   internal_notes (never reaches the client at all)
 *   pay_url        (a pay link is often supplied after the fact)
 * Also mutable after issue: status (machine only), sent_at / sent_to_email,
 * paid_at, amount_paid_cents (recomputed), payments, public_token and its
 * rotation timestamps, view telemetry, voided_at / void_reason.
 */
export const FROZEN_FIELDS = [
  "number",
  "numberSeq",
  "clientId",
  "title",
  "issueDate",
  "termsNetDays",
  "dueDate",
  "currency",
  "notes",
  "paymentInstructions",
  "payToName",
  "markupBps",
  "markupBaseCents",
  "markupCents",
  "laborSubtotalCents",
  "expenseSubtotalCents",
  "discountCents",
  "adjustmentCents",
  "subtotalCents",
  "totalCents",
  "laborHoursHundredths",
  "billToContactName",
  "billToCompany",
  "billToStreetLine1",
  "billToStreetLine2",
  "billToCity",
  "billToState",
  "billToPostalCode",
  "billToCountry",
  "billToEmail",
  "fromName",
  "fromStreet",
  "fromCityLine",
  "fromEmail",
  "fromPhone",
] as const;

export type FrozenField = (typeof FROZEN_FIELDS)[number];
