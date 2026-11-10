import { describe, expect, it } from "vitest";

import {
  billToLinesFor,
  buildInvoiceDocumentModel,
  documentHours,
  documentTotals,
  groupDocumentLines,
  type InvoiceDocumentData,
  type InvoiceDocumentLine,
  methodLabel,
  paymentParagraphsFor,
  quantityLabel,
  safeDateLabel,
  safePayUrl,
} from "@/components/invoicing/document-model";
import { sumCents } from "@/lib/invoicing/money";

/**
 * The printable document, as data. No DOM, no mocks - vitest runs
 * `environment: "node"` and only collects tests/ ** / *.test.ts, so a component
 * test would silently never run. Everything the renderer decides therefore
 * lives in the pure model, and this file is the gate on it.
 *
 * Fixtures are obviously fictional. No name, company or figure from the
 * reference document appears here, and Alex's own $200.00/hr is the only rate
 * used.
 */

const RATE = 20_000; // $200.00/hr

function line(overrides: Partial<InvoiceDocumentLine> = {}): InvoiceDocumentLine {
  return {
    sortOrder: 10,
    kind: "labor",
    groupKey: "labor:eng-1",
    groupLabel: "Sample Engagement",
    lineDate: "2026-07-01",
    description: "Sample work.",
    quantityHundredths: 100,
    unitLabel: "hr",
    unitRateCents: RATE,
    amountCents: 20_000,
    ...overrides,
  };
}

function invoice(
  overrides: Partial<InvoiceDocumentData> = {},
): InvoiceDocumentData {
  const base: InvoiceDocumentData = {
    number: "AA-1001",
    status: "issued",
    title: "Sample Client LLC - Owner's representative",
    issueDate: "2026-07-26",
    dueDate: "2026-08-25",
    termsNetDays: 30,
    currency: "USD",
    notes: null,
    paymentInstructions: "",
    payToName: null,
    payUrl: null,
    billToContactName: "Jane Doe",
    billToCompany: "Sample Client LLC",
    billToStreetLine1: "100 Example Street",
    billToStreetLine2: null,
    billToCity: "Anytown",
    billToState: "ST",
    billToPostalCode: "00000",
    billToCountry: "United States",
    billToEmail: "jane@example.com",
    fromName: "Acme Construction",
    fromStreet: null,
    fromCityLine: "Anytown",
    fromEmail: "office@example.com",
    fromPhone: "(555) 555-0100",
    laborSubtotalCents: 0,
    expenseSubtotalCents: 0,
    markupBaseCents: 0,
    markupBps: 0,
    markupCents: 0,
    discountCents: 0,
    adjustmentCents: 0,
    subtotalCents: 0,
    totalCents: 0,
    amountPaidCents: 0,
    balanceDueCents: 0,
    laborHoursHundredths: 0,
    overdue: false,
    lines: [],
    payments: [],
  };
  return { ...base, ...overrides };
}

describe("safeDateLabel", () => {
  it("formats an ISO date as US month/day/year", () => {
    expect(safeDateLabel("2026-08-25")).toBe("08/25/2026");
  });

  it("returns an empty cell rather than throwing on a missing or bad date", () => {
    // The markup row legitimately has no date. A malformed one must degrade to
    // a blank cell, not a 500 on a client staring at their own invoice.
    expect(safeDateLabel(null)).toBe("");
    expect(safeDateLabel(undefined)).toBe("");
    expect(safeDateLabel("")).toBe("");
    expect(safeDateLabel("not-a-date")).toBe("");
    expect(safeDateLabel("2026-02-30")).toBe("");
  });
});

describe("quantityLabel", () => {
  it("trims trailing zeros for both units", () => {
    expect(quantityLabel(line({ quantityHundredths: 825 }))).toBe("8.25");
    expect(quantityLabel(line({ quantityHundredths: 1100 }))).toBe("11");
    expect(quantityLabel(line({ quantityHundredths: 25 }))).toBe("0.25");
    expect(
      quantityLabel(line({ quantityHundredths: 100, unitLabel: "ea" })),
    ).toBe("1");
  });
});

describe("methodLabel", () => {
  it("maps known methods and passes anything else through", () => {
    expect(methodLabel("ach")).toBe("ACH");
    expect(methodLabel("check")).toBe("Check");
    expect(methodLabel("mystery")).toBe("mystery");
  });
});

describe("safePayUrl", () => {
  it("accepts only https", () => {
    expect(safePayUrl("https://pay.example.com/x")).toBe(
      "https://pay.example.com/x",
    );
  });

  it("refuses anything that is not https", () => {
    // A pay link points a client who is about to move money at a third party.
    // http is downgradeable and javascript: is a script injection wearing a URL.
    expect(safePayUrl("http://pay.example.com/x")).toBeNull();
    expect(safePayUrl("javascript:alert(1)")).toBeNull();
    expect(safePayUrl("data:text/html,<h1>hi</h1>")).toBeNull();
    expect(safePayUrl("not a url")).toBeNull();
    expect(safePayUrl("   ")).toBeNull();
    expect(safePayUrl(null)).toBeNull();
  });
});

describe("groupDocumentLines", () => {
  it("groups only CONSECUTIVE runs of the same key", () => {
    const groups = groupDocumentLines([
      line({ sortOrder: 10, groupKey: "a", groupLabel: "A" }),
      line({ sortOrder: 20, groupKey: "b", groupLabel: "B" }),
      line({ sortOrder: 30, groupKey: "a", groupLabel: "A" }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["a", "b", "a"]);
  });

  it("numbers every row 1..n across the whole document, in sort order", () => {
    const groups = groupDocumentLines([
      line({ sortOrder: 30, groupKey: "b", groupLabel: "B" }),
      line({ sortOrder: 10, groupKey: "a", groupLabel: "A" }),
      line({ sortOrder: 20, groupKey: "a", groupLabel: "A" }),
    ]);
    expect(groups.map((g) => g.rows.map((r) => r.index))).toEqual([[1, 2], [3]]);
  });

  it("shows a subtotal for a multi-row group and never for a single row", () => {
    const groups = groupDocumentLines([
      line({ sortOrder: 10, groupKey: "a", groupLabel: "A", amountCents: 1_000 }),
      line({ sortOrder: 20, groupKey: "a", groupLabel: "A", amountCents: 2_500 }),
      line({ sortOrder: 30, groupKey: "m", groupLabel: "Markup", amountCents: 420 }),
    ]);
    expect(groups[0]!.showSubtotal).toBe(true);
    expect(groups[0]!.subtotalCents).toBe(3_500);
    expect(groups[0]!.subtotalLabel).toBe("$35.00");
    // A one-row subtotal would just repeat the row above it.
    expect(groups[1]!.showSubtotal).toBe(false);
  });

  it("computes each subtotal from the STORED integers, so it cannot drift", () => {
    const rows = [
      line({ sortOrder: 10, groupKey: "e", kind: "expense", amountCents: 2_355 }),
      line({ sortOrder: 20, groupKey: "e", kind: "expense", amountCents: 1_038 }),
      line({ sortOrder: 30, groupKey: "e", kind: "expense", amountCents: 84_520 }),
    ];
    const [group] = groupDocumentLines(rows);
    expect(group!.subtotalCents).toBe(sumCents(rows.map((r) => r.amountCents)));
  });
});

describe("documentHours", () => {
  it("sums hours per engagement and keeps a single rate when it is uniform", () => {
    const hours = documentHours([
      line({ sortOrder: 10, quantityHundredths: 825, amountCents: 165_000 }),
      line({ sortOrder: 20, quantityHundredths: 175, amountCents: 35_000 }),
    ]);
    expect(hours.rows).toHaveLength(1);
    expect(hours.rows[0]!.hoursHundredths).toBe(1_000);
    expect(hours.rows[0]!.hoursLabel).toBe("10");
    expect(hours.rows[0]!.rateCents).toBe(RATE);
    expect(hours.totalAmountCents).toBe(200_000);
  });

  it("reports no rate at all when a group mixes rates", () => {
    // Half-rate travel on one entry means there is no single true rate for the
    // group. Printing one of them would be a lie the client could check.
    const hours = documentHours([
      line({ sortOrder: 10, quantityHundredths: 100, unitRateCents: RATE }),
      line({
        sortOrder: 20,
        quantityHundredths: 100,
        unitRateCents: 10_000,
        amountCents: 10_000,
      }),
    ]);
    expect(hours.rows[0]!.rateCents).toBeNull();
  });

  it("ignores every non-labor line", () => {
    const hours = documentHours([
      line({ sortOrder: 10, kind: "expense", groupKey: "expenses" }),
      line({ sortOrder: 20, kind: "markup", groupKey: "markup" }),
    ]);
    expect(hours.rows).toHaveLength(0);
    expect(hours.totalHoursLabel).toBe("0");
  });
});

describe("documentTotals", () => {
  it("omits every zero-valued optional row", () => {
    const rows = documentTotals(
      invoice({ laborSubtotalCents: 50_000, totalCents: 50_000 }),
    );
    expect(rows.map((r) => r.key)).toEqual(["labor", "total"]);
  });

  it("shows amount paid and balance due only once money has been received", () => {
    const rows = documentTotals(
      invoice({
        laborSubtotalCents: 50_000,
        totalCents: 50_000,
        amountPaidCents: 20_000,
        balanceDueCents: 30_000,
      }),
    );
    expect(rows.map((r) => r.key)).toEqual(["labor", "total", "paid", "balance"]);
    expect(rows.find((r) => r.key === "balance")!.valueLabel).toBe("$300.00");
  });

  it("lists expenses, markup and labor in printed order when all are present", () => {
    const rows = documentTotals(
      invoice({
        expenseSubtotalCents: 211_631,
        markupBaseCents: 211_631,
        markupBps: 1_200,
        markupCents: 25_396,
        laborSubtotalCents: 200_000,
        subtotalCents: 411_631,
        totalCents: 437_027,
      }),
    );
    expect(rows.map((r) => r.key)).toEqual([
      "expenses",
      "markup",
      "labor",
      "total",
    ]);
    expect(rows.at(-1)!.emphasis).toBe("grand");
  });
});

describe("billToLinesFor", () => {
  it("joins city, state and postal code onto one line and drops blanks", () => {
    expect(billToLinesFor(invoice())).toEqual([
      "Jane Doe",
      "Sample Client LLC",
      "100 Example Street",
      "Anytown, ST 00000",
      "United States",
      "jane@example.com",
    ]);
  });

  it("never renders a stray comma or an empty line for a partial address", () => {
    const lines = billToLinesFor(
      invoice({
        billToCompany: null,
        billToStreetLine1: "  ",
        billToState: null,
        billToPostalCode: null,
        billToEmail: null,
      }),
    );
    expect(lines).toEqual(["Jane Doe", "Anytown", "United States"]);
  });
});

describe("paymentParagraphsFor", () => {
  it("falls back to truthful contact wording when nothing is configured", () => {
    // defaultPaymentInstructions is deliberately empty - no bank details are
    // ever invented - so an unconfigured invoice must still say something true.
    const paragraphs = paymentParagraphsFor(invoice());
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]).toContain("(555) 555-0100");
    expect(paragraphs[0]).toContain("office@example.com");
    expect(paragraphs[0]).toContain("Acme Advisory");
  });

  it("prefers the snapshot and splits it on blank lines", () => {
    const paragraphs = paymentParagraphsFor(
      invoice({ paymentInstructions: "Check by mail.\n\nOr ACH on request." }),
    );
    expect(paragraphs).toEqual(["Check by mail.", "Or ACH on request."]);
  });
});

describe("buildInvoiceDocumentModel", () => {
  const expenses: InvoiceDocumentLine[] = [
    { amountCents: 2_355, date: "2026-06-04" },
    { amountCents: 1_038, date: "2026-07-15" },
    { amountCents: 84_520, date: "2026-07-15" },
  ].map((e, i) =>
    line({
      sortOrder: (i + 1) * 10,
      kind: "expense",
      groupKey: "expenses",
      groupLabel: "Reimbursable Expenses",
      lineDate: e.date,
      description: "Receipt.",
      quantityHundredths: 100,
      unitLabel: "ea",
      unitRateCents: e.amountCents,
      amountCents: e.amountCents,
    }),
  );

  const expenseSubtotal = sumCents(expenses.map((e) => e.amountCents));
  // 12% of the 87,913-cent base is 10,549.56, which rounds once, half away
  // from zero, to 10,550. Hard-coded here so a change to the rounding rule
  // breaks this test rather than quietly restating a client's invoice.
  const markupCents = 10_550;
  const laborHoursHundredths = 825;
  const laborAmount = 165_000;

  const full = invoice({
    expenseSubtotalCents: expenseSubtotal,
    markupBaseCents: expenseSubtotal,
    markupBps: 1_200,
    markupCents,
    laborSubtotalCents: laborAmount,
    laborHoursHundredths,
    subtotalCents: expenseSubtotal + laborAmount,
    totalCents: expenseSubtotal + laborAmount + markupCents,
    amountPaidCents: 0,
    balanceDueCents: expenseSubtotal + laborAmount + markupCents,
    lines: [
      ...expenses,
      line({
        sortOrder: 40,
        kind: "markup",
        groupKey: "markup",
        groupLabel: "Markup",
        lineDate: null,
        description: "12% markup on reimbursable expenses",
        quantityHundredths: 100,
        unitLabel: "ea",
        unitRateCents: markupCents,
        amountCents: markupCents,
      }),
      line({
        sortOrder: 50,
        quantityHundredths: laborHoursHundredths,
        amountCents: laborAmount,
      }),
    ],
  });

  it("reproduces the reference document's structure: grouped rows, a mid-table subtotal, a discrete markup row", () => {
    const model = buildInvoiceDocumentModel(full);
    expect(model.groups.map((g) => g.label)).toEqual([
      "Reimbursable Expenses",
      "Markup",
      "Sample Engagement",
    ]);
    // The expenses group carries a subtotal; the one-row markup group does not.
    expect(model.groups[0]!.showSubtotal).toBe(true);
    expect(model.groups[0]!.subtotalCents).toBe(expenseSubtotal);
    expect(model.groups[1]!.showSubtotal).toBe(false);
    // Markup is a thing charged, not a thing that happened on a day.
    expect(model.groups[1]!.rows[0]!.dateLabel).toBe("");
    expect(model.lineCount).toBe(5);
    expect(model.groups.flatMap((g) => g.rows.map((r) => r.index))).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it("prints a total that equals the sum of every printed row", () => {
    // The one invariant the whole design rests on, asserted against the exact
    // integers the renderer puts on the page.
    const model = buildInvoiceDocumentModel(full);
    const printed = sumCents(
      model.groups.flatMap((g) => g.rows.map((r) => r.line.amountCents)),
    );
    expect(printed).toBe(full.totalCents);
  });

  it("labels a numbered invoice and a draft differently", () => {
    expect(buildInvoiceDocumentModel(full).numberLabel).toBe("AA-1001");
    expect(buildInvoiceDocumentModel(full).isDraft).toBe(false);

    const draft = buildInvoiceDocumentModel(
      invoice({ number: null, status: "draft" }),
    );
    expect(draft.numberLabel).toBe("DRAFT");
    expect(draft.isDraft).toBe(true);
  });

  it("renders terms as Net N, or as due-on-receipt at zero days", () => {
    expect(buildInvoiceDocumentModel(invoice()).termsLabel).toBe("Net 30");
    expect(
      buildInvoiceDocumentModel(invoice({ termsNetDays: 0 })).termsLabel,
    ).toBe("Due on receipt");
    expect(
      buildInvoiceDocumentModel(invoice({ termsNetDays: 15 })).termsLabel,
    ).toBe("Net 15");
  });

  it("carries dates through as formatted strings and never as Date objects", () => {
    const model = buildInvoiceDocumentModel(full);
    expect(model.issueDateLabel).toBe("07/26/2026");
    expect(model.dueDateLabel).toBe("08/25/2026");
  });

  it("survives an invoice with no lines at all", () => {
    const model = buildInvoiceDocumentModel(invoice());
    expect(model.groups).toEqual([]);
    expect(model.lineCount).toBe(0);
    expect(model.hours.rows).toEqual([]);
    expect(model.balanceDueLabel).toBe("$0.00");
  });

  it("formats a recorded payment and keeps a negative reversal readable", () => {
    const model = buildInvoiceDocumentModel(
      invoice({
        payments: [
          {
            receivedDate: "2026-08-01",
            amountCents: 50_000,
            method: "check",
            reference: "  1042  ",
          },
          {
            receivedDate: "2026-08-06",
            amountCents: -50_000,
            method: "other",
            reference: null,
          },
        ],
      }),
    );
    expect(model.payments[0]).toEqual({
      dateLabel: "08/01/2026",
      amountLabel: "$500.00",
      methodLabel: "Check",
      reference: "1042",
    });
    expect(model.payments[1]!.amountLabel).toBe("-$500.00");
    expect(model.payments[1]!.reference).toBeNull();
  });
});

/**
 * Regression: the document had NO void state. The badge block handled only
 * `paid` and `overdue`, isOverdue() returns false for void, and previewNote was
 * set only for a draft - so a voided AA-1001 printed as an ordinary document
 * with "AMOUNT DUE $24,095.27" on it. Saving that PDF and handing it to a
 * client presents a cancelled invoice as live and payable.
 */
describe("a void invoice never prints as payable", () => {
  const voided = invoice({
    status: "void",
    voidReason: "Duplicate of AA-1002.",
    totalCents: 2_409_527,
    amountPaidCents: 0,
    balanceDueCents: 2_409_527,
  });

  it("marks the document VOID, with the reason", () => {
    const model = buildInvoiceDocumentModel(voided);
    expect(model.isVoid).toBe(true);
    expect(model.voidNotice).toBe("VOID - Duplicate of AA-1002.");
  });

  it("zeroes the amount due, whatever the lines add up to", () => {
    const model = buildInvoiceDocumentModel(voided);
    expect(model.balanceDueCents).toBe(0);
    expect(model.balanceDueLabel).toBe("$0.00");
  });

  it("still prints the Total, because the record is why a void is retained", () => {
    const total = buildInvoiceDocumentModel(voided).totals.find(
      (r) => r.key === "total",
    );
    expect(total?.valueLabel).toBe("$24,095.27");
  });

  it("zeroes the balance-due ladder row on a part-paid invoice that was voided", () => {
    const model = buildInvoiceDocumentModel(
      invoice({
        status: "void",
        voidReason: "Cheque bounced, reissuing.",
        totalCents: 100_000,
        amountPaidCents: 40_000,
        balanceDueCents: 60_000,
      }),
    );
    const balance = model.totals.find((r) => r.key === "balance");
    expect(balance?.valueLabel).toBe("$0.00");
    // What was actually received still prints. That is the audit trail.
    expect(model.totals.find((r) => r.key === "paid")?.valueLabel).toBe("$400.00");
  });

  it("says VOID with no reason rather than inventing one", () => {
    const model = buildInvoiceDocumentModel(
      invoice({ status: "void", voidReason: null }),
    );
    expect(model.voidNotice).toBe("VOID");
  });

  it("leaves every other status alone", () => {
    for (const status of ["draft", "issued", "partially_paid", "paid"] as const) {
      const model = buildInvoiceDocumentModel(
        invoice({ status, balanceDueCents: 12_345 }),
      );
      expect(model.isVoid).toBe(false);
      expect(model.voidNotice).toBeNull();
      expect(model.balanceDueCents).toBe(12_345);
    }
  });
});
