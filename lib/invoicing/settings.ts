import { contact } from "@/lib/contact";

/**
 * Firm-side constants. The `from` block and the payment instructions are
 * SNAPSHOTTED onto each invoice at issue, so changing a phone number here
 * tomorrow does not restate what a client received last year.
 */

/** Printed number prefix: "AA-1001". */
export const INVOICE_PREFIX = "AA";

export const DEFAULT_TERMS_NET_DAYS = 30;

/**
 * Alex's stated flat rate: $350.00/hr, plus expenses.
 * Kept in sync with the `engagements.hourly_rate_cents` column default by a test.
 */
export const DEFAULT_HOURLY_RATE_CENTS = 35_000;

/**
 * Zero by default. Never bill a markup nobody signed. The admin sets the agreed
 * percentage per engagement.
 */
export const DEFAULT_EXPENSE_MARKUP_BPS = 0;

export type InvoiceFromBlock = {
  name: string;
  street: string | null;
  cityLine: string | null;
  email: string;
  phone: string;
};

/**
 * The header block. `street` is null because Alex has not supplied a street
 * address and we do not invent one - an invented address on a financial
 * document is a lie with a signature under it.
 */
export const invoiceFrom: InvoiceFromBlock = {
  name: "Acme Advisory",
  street: null,
  cityLine: "Anytown",
  email: contact.email,
  phone: contact.phoneDisplay,
};

/**
 * Deliberately EMPTY. Real bank / check details are Alex's to enter in
 * Admin -> Invoices -> Settings before the first invoice goes out. Inventing an
 * ACH routing number would be a fraud vector wearing a placeholder's clothes.
 *
 * Issuing with this empty is a WARNING, not a blocker: renderPaymentBlock()
 * falls back to a truthful "contact us to arrange payment" line, and an invoice
 * that says that is honest and shippable.
 */
export const defaultPaymentInstructions = "";

// ---- New-invoice defaults --------------------------------------------------

export type InvoiceSuggestion = {
  /** Basis points. 1200 = 12%. */
  markupBps: number;
  netDays: number;
};

/** What a client with no usable engagement starts from. */
export const DEFAULT_INVOICE_SUGGESTION: InvoiceSuggestion = {
  markupBps: DEFAULT_EXPENSE_MARKUP_BPS,
  netDays: DEFAULT_TERMS_NET_DAYS,
};

export type SuggestionSource = {
  clientId: string;
  status: string;
  expenseMarkupBps: number;
  defaultTermsNetDays: number;
};

/**
 * The markup and terms a NEW invoice starts with, per client: the highest
 * agreed markup and the longest terms across that client's engagements.
 *
 * ONLY `archived` IS EXCLUDED, and that is the whole point. Reading active
 * engagements alone silently dropped the contracted markup on the last invoice
 * of every job, because the natural thing to do when a job ends is mark the
 * engagement Completed and THEN raise the final bill. The unbilled-work queries
 * do not filter on engagement status either, so that engagement's receipts were
 * still billed - at 0%. On the reference figures that is $253.96 of contracted
 * revenue dropped with nothing on screen to flag it.
 *
 * These are a STARTING POINT only. The invoice owns its own copy from the
 * moment it exists, so changing an engagement later never restates a document.
 */
export function suggestInvoiceDefaults(
  engagements: readonly SuggestionSource[],
): Map<string, InvoiceSuggestion> {
  const byClient = new Map<string, InvoiceSuggestion>();
  for (const engagement of engagements) {
    if (engagement.status === "archived") continue;
    const current = byClient.get(engagement.clientId);
    // Seeded from the FIRST engagement seen, never from a constant: seeding the
    // fold with 0 and then rescuing it with `|| 30` at the call site turned a
    // deliberate Net 0 ("due on receipt") into Net 30, and seeding with 30 would
    // hide a client whose engagements are all Net 15.
    byClient.set(engagement.clientId, {
      markupBps: current
        ? Math.max(current.markupBps, engagement.expenseMarkupBps)
        : engagement.expenseMarkupBps,
      netDays: current
        ? Math.max(current.netDays, engagement.defaultTermsNetDays)
        : engagement.defaultTermsNetDays,
    });
  }
  return byClient;
}

export type PaymentBlockSource = {
  paymentInstructions: string | null;
  payToName: string | null;
  fromEmail: string | null;
  fromPhone: string | null;
};

/**
 * The "Ways to pay" text. Uses the invoice's own SNAPSHOT when present, and
 * otherwise a truthful fallback built from the snapshotted contact details.
 */
export function renderPaymentBlock(invoice: PaymentBlockSource): string {
  const instructions = invoice.paymentInstructions?.trim();
  if (instructions) return instructions;
  const phone = invoice.fromPhone?.trim() || invoiceFrom.phone;
  const email = invoice.fromEmail?.trim() || invoiceFrom.email;
  const payee = invoice.payToName?.trim() || invoiceFrom.name;
  return `Make checks payable to ${payee}. Call ${phone} or email ${email} to arrange payment.`;
}
