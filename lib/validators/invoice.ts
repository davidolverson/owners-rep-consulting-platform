import { z } from "zod";

import { type DraftLine, totalsFromLines } from "@/lib/invoicing/math";
import { sumCents } from "@/lib/invoicing/money";
import {
  INVOICE_STATUSES,
  type InvoiceStatus,
  STATUS_LABELS,
} from "@/lib/invoicing/status";

import { billableClientSchema } from "./client";
import {
  dollarsToCents,
  isoDateField,
  optionalText,
  pastIsoDateField,
  percentToBps,
  uuidField,
} from "./invoice-fields";

/**
 * Invoice validators, plus the single gate every issue must pass.
 *
 * The status list and labels are re-exported here so admin pages import them
 * from the validator module, matching how lib/validators/lead.ts exports
 * budgetLabels / timelineLabels.
 */

export const invoiceStatuses = INVOICE_STATUSES;
export const invoiceStatusLabels: Record<InvoiceStatus, string> = STATUS_LABELS;

export const paymentMethods = [
  "check",
  "ach",
  "wire",
  "zelle",
  "cash",
  "card",
  "other",
] as const;

export type PaymentMethod = (typeof paymentMethods)[number];

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  check: "Check",
  ach: "ACH transfer",
  wire: "Wire",
  zelle: "Zelle",
  cash: "Cash",
  card: "Card",
  other: "Other",
};

export const invoiceLineKinds = [
  "labor",
  "expense",
  "markup",
  "discount",
  "adjustment",
] as const;

/** Sanity ceiling on one invoice. The reference document has ~30 rows. */
export const MAX_LINE_ITEMS = 500;

// ---- Draft create / edit ---------------------------------------------------

export const invoiceDraftSchema = z
  .object({
    clientId: uuidField,
    title: z
      .string()
      .trim()
      .min(3, "Give the invoice a project line the client will recognise.")
      .max(200, "That title is too long."),
    termsNetDays: z
      .number()
      .int("Terms must be a whole number of days.")
      .min(0, "Terms cannot be negative.")
      .max(365, "Terms longer than a year need a written contract, not a form."),
    /** Raw percent string -> BASIS POINTS. */
    markupPercent: percentToBps(),
    /** PRINTS on the invoice. */
    notes: optionalText(4000),
    /** NEVER prints. Never reaches the public view. */
    internalNotes: optionalText(4000),
    payToName: optionalText(160),
    payUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => (v === "" ? undefined : v))
      .refine(
        (v) => v === undefined || /^https:\/\/\S+$/.test(v),
        "The pay link must start with https://",
      ),
    paymentInstructions: optionalText(2000),
  })
  .transform((value) => ({
    clientId: value.clientId,
    title: value.title,
    termsNetDays: value.termsNetDays,
    markupBps: value.markupPercent,
    notes: value.notes,
    internalNotes: value.internalNotes,
    payToName: value.payToName,
    payUrl: value.payUrl,
    paymentInstructions: value.paymentInstructions,
  }));

export type InvoiceDraftInput = z.infer<typeof invoiceDraftSchema>;

// ---- Build from unbilled work ---------------------------------------------

export const buildInvoiceSchema = z
  .object({
    invoiceId: uuidField,
    clientId: uuidField,
    timeEntryIds: z.array(uuidField).default([]),
    expenseIds: z.array(uuidField).default([]),
  })
  .superRefine((value, ctx) => {
    const total = value.timeEntryIds.length + value.expenseIds.length;
    if (total === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["timeEntryIds"],
        message: "Pick at least one time entry or expense.",
      });
    }
    if (total > MAX_LINE_ITEMS) {
      ctx.addIssue({
        code: "custom",
        path: ["timeEntryIds"],
        message: `An invoice can hold at most ${MAX_LINE_ITEMS} lines.`,
      });
    }
    if (new Set(value.timeEntryIds).size !== value.timeEntryIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["timeEntryIds"],
        message: "The same time entry was selected twice.",
      });
    }
    if (new Set(value.expenseIds).size !== value.expenseIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["expenseIds"],
        message: "The same expense was selected twice.",
      });
    }
  });

export type BuildInvoiceInput = z.infer<typeof buildInvoiceSchema>;

// ---- Manual discount / adjustment lines ------------------------------------

export const manualLineSchema = z
  .object({
    invoiceId: uuidField,
    kind: z.enum(["discount", "adjustment"]),
    label: z.string().trim().min(2, "Name this line.").max(160),
    description: optionalText(2000),
    lineDate: isoDateField().optional(),
    /** Raw dollars -> CENTS. Discounts are entered negative. */
    amount: dollarsToCents(),
  })
  .superRefine((value, ctx) => {
    if (value.amount === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "Enter an amount.",
      });
    }
    if (value.kind === "discount" && value.amount > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "A discount must be negative, e.g. -250.00",
      });
    }
  })
  .transform((value) => ({
    invoiceId: value.invoiceId,
    kind: value.kind,
    label: value.label,
    description: value.description,
    lineDate: value.lineDate ?? null,
    amountCents: value.amount,
  }));

export type ManualLineInputParsed = z.infer<typeof manualLineSchema>;

// ---- Payments --------------------------------------------------------------

export const recordPaymentSchema = z
  .object({
    invoiceId: uuidField,
    receivedDate: pastIsoDateField("When did the money arrive?"),
    /** Raw dollars -> CENTS. Negative records a bounced check as a reversal. */
    amount: dollarsToCents(),
    method: z.enum(paymentMethods),
    reference: optionalText(120),
    note: optionalText(2000),
  })
  .superRefine((value, ctx) => {
    if (value.amount === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "Enter the amount received.",
      });
    }
  })
  .transform((value) => ({
    invoiceId: value.invoiceId,
    receivedDate: value.receivedDate,
    amountCents: value.amount,
    method: value.method,
    reference: value.reference,
    note: value.note,
  }));

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

// ---- The issue gate --------------------------------------------------------

export type IssuableInvoice = {
  status: InvoiceStatus;
  issueDate: string | null;
  termsNetDays: number;
  markupBps: number;
  markupBaseCents: number;
  paymentInstructions: string | null;
};

export type IssuableClient = {
  contactName: string | null;
  streetLine1: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  email: string | null;
};

export type IssueCheck = {
  ok: boolean;
  /** Hard stops. Issuing must be refused while any of these stand. */
  blockers: string[];
  /** Worth saying out loud, but not worth refusing over. */
  warnings: string[];
};

/**
 * The single gate every issue passes. Returns a typed list of reasons rather
 * than a boolean, so the admin sees "add the billing ZIP code" instead of a
 * greyed-out button with no explanation.
 */
export function assertIssuable(
  invoice: IssuableInvoice,
  client: IssuableClient,
  lines: readonly DraftLine[],
): IssueCheck {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (invoice.status !== "draft") {
    blockers.push(`This invoice is already ${invoice.status.replace("_", " ")}.`);
  }
  if (lines.length === 0) {
    blockers.push("Add at least one line before issuing.");
  }
  if (lines.length > MAX_LINE_ITEMS) {
    blockers.push(`An invoice can hold at most ${MAX_LINE_ITEMS} lines.`);
  }
  if (invoice.termsNetDays < 0) {
    blockers.push("Payment terms cannot be negative.");
  }
  if (invoice.markupBps < 0 || invoice.markupBps > 10_000) {
    blockers.push("The markup must be between 0% and 100%.");
  }
  if (invoice.issueDate !== null) {
    const dateCheck = isoDateField().safeParse(invoice.issueDate);
    if (!dateCheck.success) blockers.push("The invoice date is not a real date.");
  }

  const clientCheck = billableClientSchema.safeParse({
    contactName: client.contactName ?? "",
    streetLine1: client.streetLine1 ?? "",
    city: client.city ?? "",
    state: client.state ?? "",
    postalCode: client.postalCode ?? "",
  });
  if (!clientCheck.success) {
    for (const issue of clientCheck.error.issues) blockers.push(issue.message);
  }

  // The invariant, checked one last time before a number is burned.
  if (lines.length > 0) {
    try {
      const totals = totalsFromLines(lines, {
        markupBps: invoice.markupBps,
        markupBaseCents: invoice.markupBaseCents,
      });
      const lineSum = sumCents(lines.map((l) => l.amountCents));
      if (totals.totalCents !== lineSum) {
        blockers.push("The invoice total does not match its lines.");
      }
    } catch {
      blockers.push("The invoice total does not match its lines.");
    }
  }

  if (!invoice.paymentInstructions?.trim()) {
    warnings.push(
      "No payment instructions saved - the invoice will tell the client to call to arrange payment.",
    );
  }
  if (!client.email?.trim()) {
    warnings.push("This client has no email address, so the invoice cannot be emailed.");
  }

  return { ok: blockers.length === 0, blockers, warnings };
}
