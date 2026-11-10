import {
  applyMarkupBps,
  formatBps,
  formatCents,
  multiplyHoursByRate,
  sumCents,
} from "./money";

/**
 * Invoice assembly: turns unbilled time entries and expenses into the exact,
 * already-rounded rows that will be PERSISTED and PRINTED, plus the snapshot
 * totals that go on the invoice header.
 *
 * Pure - no database access, no Intl, no Date - so the entire money path is
 * unit-testable with no mocks at all.
 *
 * WORKED EXAMPLE (executable documentation; see tests/invoicing/math.test.ts).
 * The reference invoice this system was specified against:
 *   expenses summing              211631   ($2,116.31)
 *   markup 12% on that base       211631 * 1200 / 10000 = 25395.72 -> 25396
 *   labor 79.00h (7900) @ 27500   2172500  ($21,725.00)
 *   total 211631 + 25396 + 2172500 = 2409527 = $24,095.27
 * The markup rounds .72 up under the single documented rule
 * (divRoundHalfAwayFromZero), landing on the exact figure printed on the real
 * document. Alex's own rate is 35000 ($350.00/hr); 27500 appears here only
 * because it is the reference figure, and never as a default anywhere.
 */

export type InvoiceLineKind =
  | "labor"
  | "expense"
  | "markup"
  | "discount"
  | "adjustment";

export type UnitLabel = "hr" | "ea";

/** The materialized row, ready to insert into invoice_line_items verbatim. */
export type DraftLine = {
  sortOrder: number;
  kind: InvoiceLineKind;
  groupKey: string;
  groupLabel: string;
  lineDate: string | null;
  description: string;
  quantityHundredths: number;
  unitLabel: UnitLabel;
  unitRateCents: number;
  amountCents: number;
  engagementId: string | null;
  sourceTimeEntryId: string | null;
  sourceExpenseId: string | null;
};

export type InvoiceTotals = {
  laborSubtotalCents: number;
  expenseSubtotalCents: number;
  markupBaseCents: number;
  markupBps: number;
  markupCents: number;
  discountCents: number;
  adjustmentCents: number;
  subtotalCents: number;
  totalCents: number;
  laborHoursHundredths: number;
};

export type ExpenseSource = {
  id: string;
  engagementId: string;
  engagementTitle: string;
  expenseDate: string;
  description: string;
  vendor: string | null;
  amountCents: number;
  markupApplies: boolean;
};

export type TimeEntrySource = {
  id: string;
  engagementId: string;
  engagementTitle: string;
  engagementHourlyRateCents: number;
  workDate: string;
  description: string;
  hoursHundredths: number;
  rateCentsOverride: number | null;
};

export type ManualLineInput = {
  kind: "discount" | "adjustment";
  label: string;
  description?: string;
  lineDate?: string | null;
  amountCents: number;
};

export type BuildInvoiceLinesInput = {
  expenses: readonly ExpenseSource[];
  timeEntries: readonly TimeEntrySource[];
  /** Basis points. 1200 = 12%. */
  markupBps: number;
  manualLines?: readonly ManualLineInput[];
};

export type BuiltInvoice = {
  lines: DraftLine[];
  totals: InvoiceTotals;
};

export const EXPENSE_GROUP_KEY = "expenses";
export const EXPENSE_GROUP_LABEL = "Reimbursable Expenses";
export const MARKUP_GROUP_KEY = "markup";
export const MARKUP_GROUP_LABEL = "Markup";
export const ADJUSTMENT_GROUP_KEY = "adjustments";
export const ADJUSTMENT_GROUP_LABEL = "Adjustments";

/** Dense, 10-spaced, so a manual row can later be slotted between two rows. */
const SORT_STEP = 10;

function byString(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Materializes every line in printed order:
 *   1. reimbursable expenses (date order)
 *   2. one markup row on the AGGREGATE eligible base
 *   3. labor, grouped per engagement (engagement title, then work date)
 *   4. discounts and adjustments
 */
export function buildInvoiceLines(input: BuildInvoiceLinesInput): BuiltInvoice {
  const lines: DraftLine[] = [];

  // ---- 1. Expenses -------------------------------------------------------
  // The amount is the receipt amount verbatim. Quantity is 1 (100 hundredths)
  // and the unit rate equals the amount, so the printed row reads Qty 1 x
  // $118.40 = $118.40 with nothing to round.
  const sortedExpenses = [...input.expenses].sort(
    (a, b) => byString(a.expenseDate, b.expenseDate) || byString(a.id, b.id),
  );
  for (const expense of sortedExpenses) {
    lines.push({
      sortOrder: 0,
      kind: "expense",
      groupKey: EXPENSE_GROUP_KEY,
      groupLabel: EXPENSE_GROUP_LABEL,
      lineDate: expense.expenseDate,
      description: expense.vendor
        ? `${expense.description} (${expense.vendor})`
        : expense.description,
      quantityHundredths: 100,
      unitLabel: "ea",
      unitRateCents: expense.amountCents,
      amountCents: expense.amountCents,
      engagementId: expense.engagementId,
      sourceTimeEntryId: null,
      sourceExpenseId: expense.id,
    });
  }

  const expenseSubtotalCents = sumCents(sortedExpenses.map((e) => e.amountCents));

  // ---- 2. Markup ---------------------------------------------------------
  // Applied ONCE to the aggregated eligible base, never per line. Per-line
  // markup then summed drifts by up to n/2 cents and rounds small expenses to
  // zero markup entirely.
  const markupBaseCents = sumCents(
    sortedExpenses.filter((e) => e.markupApplies).map((e) => e.amountCents),
  );
  const markupCents = applyMarkupBps(markupBaseCents, input.markupBps);
  if (markupCents !== 0) {
    lines.push({
      sortOrder: 0,
      kind: "markup",
      groupKey: MARKUP_GROUP_KEY,
      groupLabel: MARKUP_GROUP_LABEL,
      // No date: a markup is not a thing that happened on a day.
      lineDate: null,
      description: `${formatBps(input.markupBps)} markup on reimbursable expenses (${formatCents(markupBaseCents)} basis)`,
      quantityHundredths: 100,
      unitLabel: "ea",
      unitRateCents: markupCents,
      amountCents: markupCents,
      engagementId: null,
      sourceTimeEntryId: null,
      sourceExpenseId: null,
    });
  }

  // ---- 3. Labor, grouped per engagement ----------------------------------
  const sortedEntries = [...input.timeEntries].sort(
    (a, b) =>
      byString(a.engagementTitle, b.engagementTitle) ||
      byString(a.engagementId, b.engagementId) ||
      byString(a.workDate, b.workDate) ||
      byString(a.id, b.id),
  );
  for (const entry of sortedEntries) {
    // The rate is resolved HERE, at invoice time, and then frozen onto the row.
    // Raising the engagement rate tomorrow must not restate this line.
    const unitRateCents =
      entry.rateCentsOverride ?? entry.engagementHourlyRateCents;
    lines.push({
      sortOrder: 0,
      kind: "labor",
      groupKey: `labor:${entry.engagementId}`,
      groupLabel: entry.engagementTitle,
      lineDate: entry.workDate,
      description: entry.description,
      quantityHundredths: entry.hoursHundredths,
      unitLabel: "hr",
      unitRateCents,
      // Rounded PER LINE, because this integer is what prints in the Amount
      // column and the subtotal is the sum of the printed integers.
      amountCents: multiplyHoursByRate(entry.hoursHundredths, unitRateCents),
      engagementId: entry.engagementId,
      sourceTimeEntryId: entry.id,
      sourceExpenseId: null,
    });
  }

  // ---- 4. Discounts and adjustments --------------------------------------
  for (const manual of input.manualLines ?? []) {
    lines.push({
      sortOrder: 0,
      kind: manual.kind,
      groupKey: ADJUSTMENT_GROUP_KEY,
      groupLabel: ADJUSTMENT_GROUP_LABEL,
      lineDate: manual.lineDate ?? null,
      description: manual.description ?? manual.label,
      quantityHundredths: 100,
      unitLabel: "ea",
      unitRateCents: manual.amountCents,
      amountCents: manual.amountCents,
      engagementId: null,
      sourceTimeEntryId: null,
      sourceExpenseId: null,
    });
  }

  lines.forEach((line, i) => {
    line.sortOrder = (i + 1) * SORT_STEP;
  });

  const totals = totalsFromLines(lines, {
    markupBps: input.markupBps,
    markupBaseCents,
  });

  // Belt and braces: the two independent paths to the expense subtotal must
  // agree, or the line materializer has dropped a row.
  if (totals.expenseSubtotalCents !== expenseSubtotalCents) {
    throw new Error(
      `Expense subtotal mismatch: lines say ${totals.expenseSubtotalCents}, sources say ${expenseSubtotalCents}`,
    );
  }

  return { lines, totals };
}

export type TotalsContext = {
  markupBps: number;
  /**
   * The markup-eligible expense base. Not derivable from the lines alone (a
   * line does not record whether its source expense opted out), so it is
   * carried through explicitly and persisted on the invoice, where it is
   * independently auditable by the client.
   */
  markupBaseCents: number;
};

/**
 * Folds the already-rounded persisted integers into the header totals, and
 * ASSERTS the one invariant the whole design rests on:
 *
 *   totalCents === sum of every line's amountCents
 *
 * Every line kind carries money and every kind counts. The mid-table "Subtotal"
 * rows are rendered from these same integers by groupForDisplay(), never
 * stored, so a printed subtotal cannot disagree with the rows above it.
 *
 * Throws rather than persisting a self-inconsistent invoice.
 */
export function totalsFromLines(
  lines: readonly DraftLine[],
  ctx: TotalsContext,
): InvoiceTotals {
  const amountsOfKind = (kind: InvoiceLineKind) =>
    lines.filter((l) => l.kind === kind).map((l) => l.amountCents);

  const laborSubtotalCents = sumCents(amountsOfKind("labor"));
  const expenseSubtotalCents = sumCents(amountsOfKind("expense"));
  const markupCents = sumCents(amountsOfKind("markup"));
  const discountCents = sumCents(amountsOfKind("discount"));
  const adjustmentCents = sumCents(amountsOfKind("adjustment"));

  const subtotalCents = sumCents([
    expenseSubtotalCents,
    laborSubtotalCents,
    discountCents,
    adjustmentCents,
  ]);
  const totalCents = sumCents([subtotalCents, markupCents]);

  const laborHoursHundredths = lines
    .filter((l) => l.kind === "labor")
    .reduce((sum, l) => sum + l.quantityHundredths, 0);

  const lineSum = sumCents(lines.map((l) => l.amountCents));
  if (totalCents !== lineSum) {
    throw new Error(
      `Invoice total ${totalCents} does not equal the sum of its lines ${lineSum}. Refusing to persist a self-inconsistent invoice.`,
    );
  }

  return {
    laborSubtotalCents,
    expenseSubtotalCents,
    markupBaseCents: ctx.markupBaseCents,
    markupBps: ctx.markupBps,
    markupCents,
    discountCents,
    adjustmentCents,
    subtotalCents,
    totalCents,
    laborHoursHundredths,
  };
}

export type DisplayGroup = {
  key: string;
  label: string;
  rows: DraftLine[];
  subtotalCents: number;
  /** A one-row group needs no subtotal - it would just repeat the row. */
  showSubtotal: boolean;
};

/**
 * Groups consecutive runs of `groupKey` in sort order and computes each run's
 * subtotal from the persisted amounts. RENDER-ONLY: nothing here is stored,
 * which is exactly why a printed subtotal can never drift from its rows.
 */
export function groupForDisplay(lines: readonly DraftLine[]): DisplayGroup[] {
  const ordered = [...lines].sort((a, b) => a.sortOrder - b.sortOrder);
  const groups: DisplayGroup[] = [];
  for (const line of ordered) {
    const current = groups[groups.length - 1];
    if (current && current.key === line.groupKey) {
      current.rows.push(line);
    } else {
      groups.push({
        key: line.groupKey,
        label: line.groupLabel,
        rows: [line],
        subtotalCents: 0,
        showSubtotal: false,
      });
    }
  }
  for (const group of groups) {
    group.subtotalCents = sumCents(group.rows.map((r) => r.amountCents));
    group.showSubtotal = group.rows.length >= 2;
  }
  return groups;
}

export type HoursSummaryRow = {
  engagementId: string | null;
  label: string;
  hoursHundredths: number;
  /** Null when the group mixes rates (e.g. an override on one entry). */
  rateCents: number | null;
  amountCents: number;
};

export type HoursSummary = {
  rows: HoursSummaryRow[];
  totalHoursHundredths: number;
  totalAmountCents: number;
};

/** Per-engagement hours recap. The reference invoice has no equivalent. */
export function hoursSummary(lines: readonly DraftLine[]): HoursSummary {
  const rows: HoursSummaryRow[] = [];
  const index = new Map<string, HoursSummaryRow>();
  const mixedRate = new Set<string>();

  for (const line of lines) {
    if (line.kind !== "labor") continue;
    const key = line.groupKey;
    let row = index.get(key);
    if (!row) {
      row = {
        engagementId: line.engagementId,
        label: line.groupLabel,
        hoursHundredths: 0,
        rateCents: line.unitRateCents,
        amountCents: 0,
      };
      index.set(key, row);
      rows.push(row);
    }
    if (row.rateCents !== line.unitRateCents) mixedRate.add(key);
    row.hoursHundredths += line.quantityHundredths;
    row.amountCents = sumCents([row.amountCents, line.amountCents]);
  }

  for (const [key, row] of index) {
    if (mixedRate.has(key)) row.rateCents = null;
  }

  return {
    rows,
    totalHoursHundredths: rows.reduce((s, r) => s + r.hoursHundredths, 0),
    totalAmountCents: sumCents(rows.map((r) => r.amountCents)),
  };
}

/** What the client still owes. Negative means they overpaid. */
export function balanceDueCents(
  totalCents: number,
  amountPaidCents: number,
): number {
  return sumCents([totalCents, -amountPaidCents]);
}
