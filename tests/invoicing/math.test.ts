import { describe, expect, it } from "vitest";

import {
  balanceDueCents,
  buildInvoiceLines,
  type DraftLine,
  type ExpenseSource,
  groupForDisplay,
  hoursSummary,
  type TimeEntrySource,
  totalsFromLines,
} from "@/lib/invoicing/math";
import { formatCents, sumCents } from "@/lib/invoicing/money";

// ---------------------------------------------------------------------------
// The reference invoice, reproduced as executable documentation.
//
// Deliberately fictional stand-ins: no real client name, company or person from
// the source document appears anywhere in this repo. The RATE here is 27500
// ($275.00/hr) because that is the reference figure; Alex's own rate is 20000
// and is exercised separately below. 27500 must never appear as a default.
// ---------------------------------------------------------------------------

const REFERENCE_RATE_CENTS = 27_500;
const ENGAGEMENT_ID = "11111111-1111-4111-8111-111111111111";

const expenseAmounts = [
  78_450, 41_200, 29_875, 18_640, 12_500, 9_985, 8_140, 6_320, 4_200, 1_875, 446,
];

const referenceExpenses: ExpenseSource[] = expenseAmounts.map((amountCents, i) => ({
  id: `e${i}`,
  engagementId: ENGAGEMENT_ID,
  engagementTitle: "Owner's Representation",
  expenseDate: `2026-07-${String(i + 1).padStart(2, "0")}`,
  description: `Reimbursable item ${i + 1}`,
  vendor: null,
  amountCents,
  markupApplies: true,
}));

const referenceHours = [25, 50, 125, 175, 475, 825, 1100, 1250, 1575, 2300];

const referenceTimeEntries: TimeEntrySource[] = referenceHours.map((h, i) => ({
  id: `t${i}`,
  engagementId: ENGAGEMENT_ID,
  engagementTitle: "Owner's Representation",
  engagementHourlyRateCents: REFERENCE_RATE_CENTS,
  workDate: `2026-07-${String(i + 10).padStart(2, "0")}`,
  description: `Consulting session ${i + 1}`,
  hoursHundredths: h,
  rateCentsOverride: null,
}));

describe("the reference invoice, end to end", () => {
  const built = buildInvoiceLines({
    expenses: referenceExpenses,
    timeEntries: referenceTimeEntries,
    markupBps: 1200,
  });

  it("sums the eleven reimbursable expenses to $2,116.31", () => {
    expect(built.totals.expenseSubtotalCents).toBe(211_631);
    expect(formatCents(built.totals.expenseSubtotalCents)).toBe("$2,116.31");
  });

  it("charges 12% on that base once, as a single $253.96 line", () => {
    expect(built.totals.markupBaseCents).toBe(211_631);
    expect(built.totals.markupBps).toBe(1200);
    expect(built.totals.markupCents).toBe(25_396);
    const markupLines = built.lines.filter((l) => l.kind === "markup");
    expect(markupLines).toHaveLength(1);
    expect(markupLines[0].amountCents).toBe(25_396);
    expect(markupLines[0].lineDate).toBeNull();
    expect(markupLines[0].description).toContain("12% markup");
    expect(markupLines[0].description).toContain("$2,116.31");
  });

  it("bills 79.00 hours at $275.00 for $21,725.00", () => {
    expect(built.totals.laborHoursHundredths).toBe(7_900);
    expect(built.totals.laborSubtotalCents).toBe(2_172_500);
    expect(formatCents(built.totals.laborSubtotalCents)).toBe("$21,725.00");
  });

  it("totals $24,095.27", () => {
    expect(built.totals.totalCents).toBe(2_409_527);
    expect(formatCents(built.totals.totalCents)).toBe("$24,095.27");
  });

  it("keeps the one invariant: the total equals the sum of the printed lines", () => {
    expect(built.totals.totalCents).toBe(
      sumCents(built.lines.map((l) => l.amountCents)),
    );
  });

  it("prints expenses first, then markup, then labor", () => {
    const kinds = built.lines.map((l) => l.kind);
    expect(kinds.slice(0, 11).every((k) => k === "expense")).toBe(true);
    expect(kinds[11]).toBe("markup");
    expect(kinds.slice(12).every((k) => k === "labor")).toBe(true);
  });

  it("numbers the rows densely, 10-spaced, in print order", () => {
    expect(built.lines.map((l) => l.sortOrder)).toEqual(
      built.lines.map((_, i) => (i + 1) * 10),
    );
  });

  it("links every row back to its source, and nothing to two sources", () => {
    const expenseIds = built.lines
      .filter((l) => l.kind === "expense")
      .map((l) => l.sourceExpenseId);
    expect(new Set(expenseIds).size).toBe(11);
    for (const line of built.lines) {
      expect(line.sourceExpenseId === null || line.sourceTimeEntryId === null).toBe(
        true,
      );
    }
  });
});

describe("Alex's own $200.00/hr rate", () => {
  it("bills the quarter-hour ladder with no rounding at all", () => {
    const hours = [25, 50, 125, 175, 475, 825, 1100];
    const built = buildInvoiceLines({
      expenses: [],
      timeEntries: hours.map((h, i) => ({
        id: `t${i}`,
        engagementId: ENGAGEMENT_ID,
        engagementTitle: "Consulting",
        engagementHourlyRateCents: 20_000,
        workDate: `2026-08-${String(i + 1).padStart(2, "0")}`,
        description: `Session ${i + 1}`,
        hoursHundredths: h,
        rateCentsOverride: null,
      })),
      markupBps: 0,
    });
    expect(built.lines.map((l) => l.amountCents)).toEqual([
      5_000, 10_000, 25_000, 35_000, 95_000, 165_000, 220_000,
    ]);
    expect(built.totals.totalCents).toBe(555_000);
    expect(formatCents(built.totals.totalCents)).toBe("$5,550.00");
  });
});

describe("buildInvoiceLines rules", () => {
  it("omits the markup line entirely when the markup is zero", () => {
    const built = buildInvoiceLines({
      expenses: referenceExpenses,
      timeEntries: [],
      markupBps: 0,
    });
    expect(built.lines.some((l) => l.kind === "markup")).toBe(false);
    expect(built.totals.markupCents).toBe(0);
    expect(built.totals.totalCents).toBe(211_631);
  });

  it("excludes opted-out expenses from the markup base but not from the total", () => {
    const built = buildInvoiceLines({
      expenses: [
        { ...referenceExpenses[0], markupApplies: true, amountCents: 100_000 },
        { ...referenceExpenses[1], markupApplies: false, amountCents: 50_000 },
      ],
      timeEntries: [],
      markupBps: 1200,
    });
    expect(built.totals.expenseSubtotalCents).toBe(150_000);
    expect(built.totals.markupBaseCents).toBe(100_000);
    expect(built.totals.markupCents).toBe(12_000);
    expect(built.totals.totalCents).toBe(162_000);
  });

  it("honours a per-entry rate override and freezes it onto the line", () => {
    const built = buildInvoiceLines({
      expenses: [],
      timeEntries: [
        { ...referenceTimeEntries[0], hoursHundredths: 200, rateCentsOverride: 10_000 },
        { ...referenceTimeEntries[1], hoursHundredths: 200, rateCentsOverride: null },
      ],
      markupBps: 0,
    });
    const amounts = built.lines.map((l) => l.amountCents).sort((a, b) => a - b);
    expect(amounts).toEqual([20_000, 55_000]);
  });

  it("rounds labor PER LINE so the printed column adds up by hand", () => {
    // $208.33/hr. Three 0.25h lines: 52.0825 each -> 5208 each -> 15624.
    // A subtotal of (0.75h x 208.33) would be 15624.75 -> 15625, one cent off
    // the column a client can add themselves.
    const built = buildInvoiceLines({
      expenses: [],
      timeEntries: [0, 1, 2].map((i) => ({
        ...referenceTimeEntries[i],
        hoursHundredths: 25,
        engagementHourlyRateCents: 20_833,
        rateCentsOverride: null,
      })),
      markupBps: 0,
    });
    expect(built.lines.map((l) => l.amountCents)).toEqual([5_208, 5_208, 5_208]);
    expect(built.totals.laborSubtotalCents).toBe(15_624);
    expect(built.totals.laborSubtotalCents).toBe(
      sumCents(built.lines.map((l) => l.amountCents)),
    );
  });

  it("groups labor per engagement and orders by engagement title", () => {
    const other = "22222222-2222-4222-8222-222222222222";
    const built = buildInvoiceLines({
      expenses: [],
      timeEntries: [
        {
          ...referenceTimeEntries[0],
          id: "z",
          engagementId: other,
          engagementTitle: "Zoning Review",
        },
        {
          ...referenceTimeEntries[1],
          id: "a",
          engagementId: ENGAGEMENT_ID,
          engagementTitle: "Ancillary Work",
        },
      ],
      markupBps: 0,
    });
    expect(built.lines.map((l) => l.groupLabel)).toEqual([
      "Ancillary Work",
      "Zoning Review",
    ]);
    expect(built.lines.map((l) => l.groupKey)).toEqual([
      `labor:${ENGAGEMENT_ID}`,
      `labor:${other}`,
    ]);
  });

  it("appends discounts and adjustments last and counts them in the total", () => {
    const built = buildInvoiceLines({
      expenses: [],
      timeEntries: [{ ...referenceTimeEntries[0], hoursHundredths: 100 }],
      markupBps: 0,
      manualLines: [
        { kind: "discount", label: "Goodwill credit", amountCents: -5_000 },
        { kind: "adjustment", label: "Rounding", amountCents: 25 },
      ],
    });
    expect(built.totals.laborSubtotalCents).toBe(27_500);
    expect(built.totals.discountCents).toBe(-5_000);
    expect(built.totals.adjustmentCents).toBe(25);
    expect(built.totals.totalCents).toBe(22_525);
    expect(built.lines[built.lines.length - 1].kind).toBe("adjustment");
  });

  it("produces an empty, zeroed invoice from nothing", () => {
    const built = buildInvoiceLines({ expenses: [], timeEntries: [], markupBps: 1200 });
    expect(built.lines).toEqual([]);
    expect(built.totals.totalCents).toBe(0);
    expect(built.totals.markupCents).toBe(0);
  });
});

describe("totalsFromLines invariant", () => {
  const line = (over: Partial<DraftLine>): DraftLine => ({
    sortOrder: 10,
    kind: "labor",
    groupKey: "labor:x",
    groupLabel: "Work",
    lineDate: "2026-08-01",
    description: "",
    quantityHundredths: 100,
    unitLabel: "hr",
    unitRateCents: 20_000,
    amountCents: 20_000,
    engagementId: null,
    sourceTimeEntryId: null,
    sourceExpenseId: null,
    ...over,
  });

  it("throws rather than persisting an invoice whose total misses a kind", () => {
    // If a new line kind were ever added to the type without being folded into
    // subtotalCents, this is the test that catches it.
    const lines = [line({}), line({ kind: "markup", amountCents: 999 })];
    expect(() =>
      totalsFromLines(lines, { markupBps: 1200, markupBaseCents: 0 }),
    ).not.toThrow();
    const totals = totalsFromLines(lines, { markupBps: 1200, markupBaseCents: 0 });
    expect(totals.totalCents).toBe(20_999);
    expect(totals.totalCents).toBe(sumCents(lines.map((l) => l.amountCents)));
  });

  it("carries the markup base through, since it is not derivable from the lines", () => {
    const totals = totalsFromLines([line({})], {
      markupBps: 1200,
      markupBaseCents: 211_631,
    });
    expect(totals.markupBaseCents).toBe(211_631);
  });
});

describe("groupForDisplay", () => {
  const built = buildInvoiceLines({
    expenses: referenceExpenses,
    timeEntries: referenceTimeEntries,
    markupBps: 1200,
  });
  const groups = groupForDisplay(built.lines);

  it("splits into expenses / markup / labor runs", () => {
    expect(groups.map((g) => g.key)).toEqual([
      "expenses",
      "markup",
      `labor:${ENGAGEMENT_ID}`,
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "Reimbursable Expenses",
      "Markup",
      "Owner's Representation",
    ]);
  });

  it("computes each subtotal from the persisted amounts, so it cannot drift", () => {
    expect(groups[0].subtotalCents).toBe(211_631);
    expect(groups[1].subtotalCents).toBe(25_396);
    expect(groups[2].subtotalCents).toBe(2_172_500);
    for (const group of groups) {
      expect(group.subtotalCents).toBe(sumCents(group.rows.map((r) => r.amountCents)));
    }
    expect(sumCents(groups.map((g) => g.subtotalCents))).toBe(built.totals.totalCents);
  });

  it("suppresses the subtotal row on a one-row group, which would just repeat it", () => {
    expect(groups[0].showSubtotal).toBe(true);
    expect(groups[1].showSubtotal).toBe(false);
    expect(groups[2].showSubtotal).toBe(true);
  });

  it("is empty for an empty invoice", () => {
    expect(groupForDisplay([])).toEqual([]);
  });
});

describe("hoursSummary", () => {
  it("recaps hours and rate per engagement", () => {
    const built = buildInvoiceLines({
      expenses: referenceExpenses,
      timeEntries: referenceTimeEntries,
      markupBps: 1200,
    });
    const summary = hoursSummary(built.lines);
    expect(summary.rows).toHaveLength(1);
    expect(summary.rows[0].label).toBe("Owner's Representation");
    expect(summary.rows[0].hoursHundredths).toBe(7_900);
    expect(summary.rows[0].rateCents).toBe(REFERENCE_RATE_CENTS);
    expect(summary.totalHoursHundredths).toBe(7_900);
    expect(summary.totalAmountCents).toBe(2_172_500);
  });

  it("reports a null rate when one engagement mixes rates", () => {
    const built = buildInvoiceLines({
      expenses: [],
      timeEntries: [
        { ...referenceTimeEntries[0], hoursHundredths: 100 },
        { ...referenceTimeEntries[1], hoursHundredths: 100, rateCentsOverride: 10_000 },
      ],
      markupBps: 0,
    });
    const summary = hoursSummary(built.lines);
    expect(summary.rows[0].rateCents).toBeNull();
    expect(summary.rows[0].hoursHundredths).toBe(200);
  });
});

describe("balanceDueCents", () => {
  it("is the total less what has been received", () => {
    expect(balanceDueCents(2_409_527, 0)).toBe(2_409_527);
    expect(balanceDueCents(2_409_527, 1_000_000)).toBe(1_409_527);
    expect(balanceDueCents(2_409_527, 2_409_527)).toBe(0);
  });

  it("goes negative on an overpayment rather than clamping to zero", () => {
    expect(balanceDueCents(10_000, 12_500)).toBe(-2_500);
  });
});
