import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type {
  InvoiceDocumentData,
  InvoiceDocumentLine,
} from "@/components/invoicing/document-model";
import InvoiceDocument from "@/components/invoicing/invoice-document";

/**
 * A real render gate for the printable document.
 *
 * vitest runs `environment: "node"` and collects only tests/ ** / *.test.ts, so
 * there is no jsdom and no React Testing Library (both would be new heavy
 * dependencies, which this project forbids). `renderToStaticMarkup` needs
 * neither: React and react-dom are already here, the component is synchronous,
 * and static HTML is exactly what we want to assert about a document whose
 * whole job is to print.
 *
 * What this file exists to catch that typecheck cannot: a table that lost its
 * caption or its scope attributes, a total that stops matching its rows, and -
 * most importantly - an internal identifier reaching the DOM of the one
 * unauthenticated page in the app.
 */

const RATE = 20_000; // $200.00/hr, Alex's flat rate.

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
    amountCents: RATE,
    ...overrides,
  };
}

const EXPENSE_A = 2_355;
const EXPENSE_B = 84_520;
const EXPENSE_SUBTOTAL = EXPENSE_A + EXPENSE_B;
const MARKUP_CENTS = 10_425; // 12% of the 86,875-cent base, rounded once
const LABOR_CENTS = 165_000; // 8.25h at $200.00
const TOTAL_CENTS = EXPENSE_SUBTOTAL + MARKUP_CENTS + LABOR_CENTS;

const invoice: InvoiceDocumentData = {
  number: "AA-1001",
  status: "partially_paid",
  title: "Sample Client LLC - Owner's representative",
  issueDate: "2026-07-26",
  dueDate: "2026-08-25",
  termsNetDays: 30,
  currency: "USD",
  notes: "Thanks for the quick turnaround on the survey.",
  paymentInstructions: "Check by mail.\n\nOr ACH on request.",
  payToName: "Acme Construction",
  payUrl: "https://pay.example.com/abc",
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
  laborSubtotalCents: LABOR_CENTS,
  expenseSubtotalCents: EXPENSE_SUBTOTAL,
  markupBaseCents: EXPENSE_SUBTOTAL,
  markupBps: 1_200,
  markupCents: MARKUP_CENTS,
  discountCents: 0,
  adjustmentCents: 0,
  subtotalCents: EXPENSE_SUBTOTAL + LABOR_CENTS,
  totalCents: TOTAL_CENTS,
  amountPaidCents: 50_000,
  balanceDueCents: TOTAL_CENTS - 50_000,
  laborHoursHundredths: 825,
  overdue: false,
  lines: [
    line({
      sortOrder: 10,
      kind: "expense",
      groupKey: "expenses",
      groupLabel: "Reimbursable Expenses",
      lineDate: "2026-06-04",
      description: "Permit filing fee.",
      unitLabel: "ea",
      unitRateCents: EXPENSE_A,
      amountCents: EXPENSE_A,
    }),
    line({
      sortOrder: 20,
      kind: "expense",
      groupKey: "expenses",
      groupLabel: "Reimbursable Expenses",
      lineDate: "2026-07-15",
      description: "Survey subcontract.",
      unitLabel: "ea",
      unitRateCents: EXPENSE_B,
      amountCents: EXPENSE_B,
    }),
    line({
      sortOrder: 30,
      kind: "markup",
      groupKey: "markup",
      groupLabel: "Markup",
      lineDate: null,
      description: "12% markup on reimbursable expenses",
      unitLabel: "ea",
      unitRateCents: MARKUP_CENTS,
      amountCents: MARKUP_CENTS,
    }),
    line({
      sortOrder: 40,
      quantityHundredths: 825,
      description: "Bid analysis and comms with the design team.",
      amountCents: LABOR_CENTS,
    }),
  ],
  payments: [
    {
      receivedDate: "2026-08-01",
      amountCents: 50_000,
      method: "check",
      reference: "1042",
    },
  ],
};

function render(data: InvoiceDocumentData, previewNote?: string): string {
  return renderToStaticMarkup(
    createElement(InvoiceDocument, { invoice: data, previewNote }),
  );
}

describe("InvoiceDocument", () => {
  const html = render(invoice);

  it("reproduces every block the reference invoice carries", () => {
    expect(html).toContain(">INVOICE<");
    expect(html).toContain("Acme Construction");
    expect(html).toContain("Anytown");
    expect(html).toContain("office@example.com");
    expect(html).toContain("(555) 555-0100");
    expect(html).toContain("Sample Client LLC - Owner&#x27;s representative");
    expect(html).toContain("BILL TO");
    expect(html).toContain("INVOICE DETAILS");
    expect(html).toContain("Invoice no.");
    expect(html).toContain("AA-1001");
    expect(html).toContain("Net 30");
    expect(html).toContain("07/26/2026");
    expect(html).toContain("08/25/2026");
    expect(html).toContain("Product or service");
    expect(html).toContain("Reimbursable Expenses");
    expect(html).toContain("Subtotal / Reimbursable Expenses");
    expect(html).toContain("Markup");
    expect(html).toContain("WAYS TO PAY");
    expect(html).toContain("VIEW AND PAY");
  });

  it("carries the brand mark, not a bare wordmark", () => {
    expect(html).toContain("<svg");
    expect(html).toContain('aria-label="Acme Advisory"');
  });

  it("improves on the reference: hours summary, markup workings, paid vs due", () => {
    expect(html).toContain("HOURS SUMMARY");
    expect(html).toContain("HOW THE MARKUP WAS CALCULATED");
    expect(html).toContain("Amount paid");
    expect(html).toContain("Balance due");
    expect(html).toContain("AMOUNT DUE");
    expect(html).toContain("PAYMENTS RECEIVED");
    expect(html).toContain("NOTES");
  });

  it("prints a total, an amount paid and a balance that agree with each other", () => {
    // 86,875 expenses + 10,425 markup + 165,000 labor = 262,300, less the
    // 50,000 already received. Hard-coded so a drift in either direction fails
    // here rather than on a client's desk.
    expect(html).toContain("$2,623.00"); // total
    expect(html).toContain("$500.00"); // paid
    expect(html).toContain("$2,123.00"); // balance
  });

  it("keeps accessible table semantics", () => {
    expect(html).toContain("<caption");
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toContain("<thead");
    // The repeated print footer is decoration on paper, not content.
    expect(html).toContain('<tfoot class="inv-running-foot" aria-hidden="true">');
  });

  it("never leaks an internal identifier into the client-facing DOM", () => {
    // The public projection carries no ids at all, and the renderer must not
    // reintroduce one via a key, a data attribute or an anchor.
    expect(html).not.toContain("eng-1");
    expect(html).not.toContain("labor:");
    expect(html).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  });

  it("renders a preview banner only when one is asked for", () => {
    expect(html).not.toContain("PREVIEW");
    expect(render(invoice, "PREVIEW / NOT ISSUED.")).toContain(
      "PREVIEW / NOT ISSUED.",
    );
  });

  it("omits the pay button entirely when the link is not https", () => {
    const unsafe = render({ ...invoice, payUrl: "http://pay.example.com/abc" });
    expect(unsafe).not.toContain("VIEW AND PAY");
    expect(unsafe).not.toContain("pay.example.com");
  });

  it("still renders a truthful ways-to-pay block with no instructions set", () => {
    const bare = render({
      ...invoice,
      paymentInstructions: "",
      payUrl: null,
    });
    expect(bare).toContain("WAYS TO PAY");
    expect(bare).toContain("(555) 555-0100");
    expect(bare).not.toContain("VIEW AND PAY");
  });

  it("renders an empty invoice without throwing", () => {
    const empty = render({
      ...invoice,
      lines: [],
      payments: [],
      notes: null,
      laborSubtotalCents: 0,
      expenseSubtotalCents: 0,
      markupBaseCents: 0,
      markupBps: 0,
      markupCents: 0,
      subtotalCents: 0,
      totalCents: 0,
      amountPaidCents: 0,
      balanceDueCents: 0,
      laborHoursHundredths: 0,
    });
    expect(empty).toContain("No line items on this invoice.");
    expect(empty).not.toContain("HOURS SUMMARY");
  });

  it("shows a draft as DRAFT rather than inventing a number", () => {
    const draft = render({ ...invoice, number: null, status: "draft" });
    expect(draft).toContain("DRAFT");
    expect(draft).not.toContain("AA-1001");
  });

  it("stamps a past-due invoice and a paid one differently", () => {
    expect(render({ ...invoice, overdue: true })).toContain("PAST DUE");
    expect(render({ ...invoice, status: "paid" })).toContain("PAID IN FULL");
    expect(html).not.toContain("PAST DUE");
  });
});
