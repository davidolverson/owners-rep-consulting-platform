import { formatIsoUs, isIsoDate } from "@/lib/invoicing/dates";
import { formatCents, formatHours, sumCents } from "@/lib/invoicing/money";
import { renderPaymentBlock } from "@/lib/invoicing/settings";
import type { InvoiceStatus } from "@/lib/invoicing/status";

/**
 * The printable invoice, as data.
 *
 * Everything the document renders is derived HERE, in a pure module with no
 * JSX, no database access and no React, so the whole layout can be unit-tested
 * without a DOM (vitest runs `environment: "node"` and only collects
 * tests/**\/*.test.ts, so a component test would silently never run).
 *
 * WHAT THIS MODULE IS NOT ALLOWED TO DO
 * It never computes money. Every cent it reports is an integer that was already
 * rounded and PERSISTED by lib/invoicing/math.ts at build time and frozen at
 * issue. The only arithmetic here is `sumCents` over stored integers, used for
 * the mid-table group subtotals - which are rendered, never stored, precisely
 * so a printed subtotal cannot disagree with the rows printed above it.
 */

/** A line as the document needs it. Deliberately the INTERSECTION of the
 * public projection (lib/queries/invoices.ts PublicInvoiceLine) and the raw
 * admin row, so both can be passed without an adapter: `unitLabel`, `kind` and
 * `method` are widened to what the database column actually is. */
export type InvoiceDocumentLine = {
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

export type InvoiceDocumentPayment = {
  receivedDate: string;
  amountCents: number;
  method: string;
  reference: string | null;
};

/**
 * The fully-resolved invoice the document renders. `PublicInvoiceView` from
 * lib/queries/invoices.ts is assignable to this as-is; so is an admin row once
 * the caller has filled in the draft fallbacks (a draft has no number, no issue
 * date and no bill-to snapshot yet, which is why those stay nullable).
 */
export type InvoiceDocumentData = {
  number: string | null;
  status: InvoiceStatus;
  title: string;
  issueDate: string | null;
  dueDate: string | null;
  termsNetDays: number;
  currency: string;
  notes: string | null;
  /**
   * Optional because the PUBLIC projection cannot supply it and never needs to:
   * voiding nulls the public token, so a void invoice has no client link left
   * to open. It matters on the ADMIN preview, which is the one place a void
   * document can still be printed and handed to somebody.
   */
  voidReason?: string | null;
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
  lines: readonly InvoiceDocumentLine[];
  payments: readonly InvoiceDocumentPayment[];
};

/** A printed row: the stored line plus its 1-based position in the document. */
export type DocumentRow = {
  index: number;
  line: InvoiceDocumentLine;
  /** "06/04/2026", or "" for a row that is not a thing that happened on a day. */
  dateLabel: string;
  /** "8.25" for hours, "1" for a unit quantity. */
  qtyLabel: string;
  rateLabel: string;
  amountLabel: string;
};

export type DocumentGroup = {
  key: string;
  label: string;
  rows: DocumentRow[];
  subtotalCents: number;
  subtotalLabel: string;
  /** A one-row group needs no subtotal - it would only repeat the row. */
  showSubtotal: boolean;
};

export type DocumentHoursRow = {
  label: string;
  hoursHundredths: number;
  hoursLabel: string;
  /** Null when the group mixes rates, so no single rate is truthful. */
  rateCents: number | null;
  amountCents: number;
};

export type DocumentHours = {
  rows: DocumentHoursRow[];
  totalHoursHundredths: number;
  totalHoursLabel: string;
  totalAmountCents: number;
};

/** One row of the totals ladder at the foot of the document. */
export type DocumentTotalRow = {
  key: string;
  label: string;
  valueCents: number;
  valueLabel: string;
  emphasis: "normal" | "strong" | "grand";
};

export type InvoiceDocumentModel = {
  /** "AA-1001", or "DRAFT" when the number has not been burned yet. */
  numberLabel: string;
  isDraft: boolean;
  isVoid: boolean;
  /** "VOID" / "VOID - Duplicate of LC-1002." Null unless the invoice is void. */
  voidNotice: string | null;
  termsLabel: string;
  issueDateLabel: string;
  dueDateLabel: string;
  groups: DocumentGroup[];
  lineCount: number;
  hours: DocumentHours;
  totals: DocumentTotalRow[];
  balanceDueCents: number;
  balanceDueLabel: string;
  /** Address block lines, already trimmed and blank-filtered. */
  billToLines: string[];
  fromLines: string[];
  /** "Ways to pay" prose, split on blank lines into paragraphs. */
  paymentParagraphs: string[];
  payUrl: string | null;
  payments: {
    dateLabel: string;
    amountLabel: string;
    methodLabel: string;
    reference: string | null;
  }[];
};

const METHOD_LABELS: Record<string, string> = {
  check: "Check",
  ach: "ACH",
  wire: "Wire",
  zelle: "Zelle",
  cash: "Cash",
  card: "Card",
  other: "Other",
};

/**
 * Date formatting that cannot throw on a bad row. `formatIsoUs` rejects a
 * malformed string loudly, which is right for the money path and wrong for a
 * client staring at their own invoice: one bad character should not 500 the
 * page. An empty cell is the honest degradation.
 */
export function safeDateLabel(iso: string | null | undefined): string {
  if (!isIsoDate(iso)) return "";
  return formatIsoUs(iso);
}

export function methodLabel(method: string): string {
  return METHOD_LABELS[method] ?? method;
}

/**
 * Quantity is stored in hundredths for BOTH units: 825 is 8.25 hours, 100 is a
 * quantity of 1. `formatHours` trims trailing zeros, so the same formatter is
 * correct for both and there is no second rule to keep in step.
 */
export function quantityLabel(line: InvoiceDocumentLine): string {
  return formatHours(line.quantityHundredths);
}

/**
 * Groups CONSECUTIVE runs of `groupKey` in sort order - the same rule as
 * lib/invoicing/math.ts groupForDisplay, applied to the lighter document line -
 * and numbers every row 1..n across the whole document, skipping subtotal rows.
 * That is exactly how the reference invoice numbers its rows.
 */
export function groupDocumentLines(
  lines: readonly InvoiceDocumentLine[],
): DocumentGroup[] {
  // Array.prototype.sort is stable, so equal sortOrders keep the order the
  // query returned them in (which is already sortOrder, createdAt, id).
  const ordered = [...lines].sort((a, b) => a.sortOrder - b.sortOrder);

  const groups: DocumentGroup[] = [];
  let index = 0;

  for (const line of ordered) {
    index += 1;
    const row: DocumentRow = {
      index,
      line,
      dateLabel: safeDateLabel(line.lineDate),
      qtyLabel: quantityLabel(line),
      rateLabel: formatCents(line.unitRateCents),
      amountLabel: formatCents(line.amountCents),
    };
    const current = groups[groups.length - 1];
    if (current && current.key === line.groupKey) {
      current.rows.push(row);
    } else {
      groups.push({
        key: line.groupKey,
        label: line.groupLabel,
        rows: [row],
        subtotalCents: 0,
        subtotalLabel: "",
        showSubtotal: false,
      });
    }
  }

  for (const group of groups) {
    group.subtotalCents = sumCents(group.rows.map((r) => r.line.amountCents));
    group.subtotalLabel = formatCents(group.subtotalCents);
    group.showSubtotal = group.rows.length >= 2;
  }

  return groups;
}

/** Per-engagement hours recap. The reference invoice has no equivalent. */
export function documentHours(
  lines: readonly InvoiceDocumentLine[],
): DocumentHours {
  const rows: DocumentHoursRow[] = [];
  const index = new Map<string, DocumentHoursRow>();
  const mixedRate = new Set<string>();

  for (const line of lines) {
    if (line.kind !== "labor") continue;
    let row = index.get(line.groupKey);
    if (!row) {
      row = {
        label: line.groupLabel,
        hoursHundredths: 0,
        hoursLabel: "",
        rateCents: line.unitRateCents,
        amountCents: 0,
      };
      index.set(line.groupKey, row);
      rows.push(row);
    }
    if (row.rateCents !== line.unitRateCents) mixedRate.add(line.groupKey);
    row.hoursHundredths += line.quantityHundredths;
    row.amountCents = sumCents([row.amountCents, line.amountCents]);
  }

  for (const [key, row] of index) {
    if (mixedRate.has(key)) row.rateCents = null;
    row.hoursLabel = formatHours(row.hoursHundredths);
  }

  const totalHoursHundredths = rows.reduce((s, r) => s + r.hoursHundredths, 0);
  return {
    rows,
    totalHoursHundredths,
    totalHoursLabel: formatHours(totalHoursHundredths),
    totalAmountCents: sumCents(rows.map((r) => r.amountCents)),
  };
}

/**
 * The totals ladder. Zero-valued optional rows are omitted, because a line that
 * says "Discount $0.00" invites the question "why is there a discount?".
 * Expense, labor and markup rows appear only when that kind is present at all.
 */
/**
 * A void invoice is owed nothing, whatever its lines add up to. The document
 * still prints its Total, because the record of what it once claimed is the
 * whole reason a void invoice is retained rather than deleted - but every
 * "still owed" figure on it reads zero.
 */
export function effectiveBalanceCents(invoice: InvoiceDocumentData): number {
  return invoice.status === "void" ? 0 : invoice.balanceDueCents;
}

export function documentTotals(
  invoice: InvoiceDocumentData,
): DocumentTotalRow[] {
  const rows: DocumentTotalRow[] = [];

  const push = (
    key: string,
    label: string,
    valueCents: number,
    emphasis: DocumentTotalRow["emphasis"] = "normal",
  ) => {
    rows.push({
      key,
      label,
      valueCents,
      valueLabel: formatCents(valueCents),
      emphasis,
    });
  };

  if (invoice.expenseSubtotalCents !== 0) {
    push("expenses", "Reimbursable expenses", invoice.expenseSubtotalCents);
  }
  if (invoice.markupCents !== 0) {
    push("markup", "Markup on expenses", invoice.markupCents);
  }
  if (invoice.laborSubtotalCents !== 0) {
    push("labor", "Consulting", invoice.laborSubtotalCents);
  }
  if (invoice.discountCents !== 0) {
    push("discount", "Discount", invoice.discountCents);
  }
  if (invoice.adjustmentCents !== 0) {
    push("adjustment", "Adjustment", invoice.adjustmentCents);
  }

  push("total", "Total", invoice.totalCents, "grand");

  if (invoice.amountPaidCents !== 0) {
    push("paid", "Amount paid", invoice.amountPaidCents);
    push("balance", "Balance due", effectiveBalanceCents(invoice), "strong");
  }

  return rows;
}

function nonEmpty(values: readonly (string | null | undefined)[]): string[] {
  return values
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0);
}

export function billToLinesFor(invoice: InvoiceDocumentData): string[] {
  const cityStateZip = nonEmpty([
    invoice.billToCity,
    invoice.billToState,
  ]).join(", ");
  const zip = invoice.billToPostalCode?.trim() ?? "";
  return nonEmpty([
    invoice.billToContactName,
    invoice.billToCompany,
    invoice.billToStreetLine1,
    invoice.billToStreetLine2,
    [cityStateZip, zip].filter((s) => s.length > 0).join(" "),
    invoice.billToCountry,
    invoice.billToEmail,
  ]);
}

export function fromLinesFor(invoice: InvoiceDocumentData): string[] {
  return nonEmpty([
    invoice.fromStreet,
    invoice.fromCityLine,
    invoice.fromEmail,
    invoice.fromPhone,
  ]);
}

/** Splits the snapshotted instructions on blank lines. Never invents content. */
export function paymentParagraphsFor(invoice: InvoiceDocumentData): string[] {
  const text = renderPaymentBlock({
    paymentInstructions: invoice.paymentInstructions,
    payToName: invoice.payToName,
    fromEmail: invoice.fromEmail,
    fromPhone: invoice.fromPhone,
  });
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/**
 * Only an https link is ever rendered as "View and pay". An http or javascript:
 * value in that column would be a phishing surface pointed at a client who is
 * about to move money.
 */
export function safePayUrl(payUrl: string | null): string | null {
  if (!payUrl) return null;
  const trimmed = payUrl.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function buildInvoiceDocumentModel(
  invoice: InvoiceDocumentData,
): InvoiceDocumentModel {
  const groups = groupDocumentLines(invoice.lines);
  const isVoid = invoice.status === "void";
  const voidReason = invoice.voidReason?.trim();
  const balanceDueCents = effectiveBalanceCents(invoice);
  return {
    numberLabel: invoice.number?.trim() || "DRAFT",
    isDraft: !invoice.number?.trim(),
    isVoid,
    voidNotice: isVoid ? (voidReason ? `VOID - ${voidReason}` : "VOID") : null,
    termsLabel: invoice.termsNetDays === 0 ? "Due on receipt" : `Net ${invoice.termsNetDays}`,
    issueDateLabel: safeDateLabel(invoice.issueDate),
    dueDateLabel: safeDateLabel(invoice.dueDate),
    groups,
    lineCount: groups.reduce((n, g) => n + g.rows.length, 0),
    hours: documentHours(invoice.lines),
    totals: documentTotals(invoice),
    balanceDueCents,
    balanceDueLabel: formatCents(balanceDueCents),
    billToLines: billToLinesFor(invoice),
    fromLines: fromLinesFor(invoice),
    paymentParagraphs: paymentParagraphsFor(invoice),
    payUrl: safePayUrl(invoice.payUrl),
    payments: invoice.payments.map((p) => ({
      dateLabel: safeDateLabel(p.receivedDate),
      amountLabel: formatCents(p.amountCents),
      methodLabel: methodLabel(p.method),
      reference: p.reference?.trim() || null,
    })),
  };
}
