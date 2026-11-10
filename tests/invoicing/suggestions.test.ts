import { describe, expect, it } from "vitest";

import {
  DEFAULT_EXPENSE_MARKUP_BPS,
  DEFAULT_INVOICE_SUGGESTION,
  DEFAULT_TERMS_NET_DAYS,
  suggestInvoiceDefaults,
  type SuggestionSource,
} from "@/lib/invoicing/settings";

const CLIENT = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-8888-4777-8666-555555555555";

function engagement(over: Partial<SuggestionSource> = {}): SuggestionSource {
  return {
    clientId: CLIENT,
    status: "active",
    expenseMarkupBps: 1200,
    defaultTermsNetDays: 30,
    ...over,
  };
}

describe("suggestInvoiceDefaults", () => {
  it("takes the highest agreed markup and the longest terms per client", () => {
    const map = suggestInvoiceDefaults([
      engagement({ expenseMarkupBps: 500, defaultTermsNetDays: 15 }),
      engagement({ expenseMarkupBps: 1200, defaultTermsNetDays: 45 }),
      engagement({ clientId: OTHER, expenseMarkupBps: 0, defaultTermsNetDays: 7 }),
    ]);
    expect(map.get(CLIENT)).toEqual({ markupBps: 1200, netDays: 45 });
    expect(map.get(OTHER)).toEqual({ markupBps: 0, netDays: 7 });
  });

  /**
   * Regression: the page read `listEngagements({ status: "active" })`, so the
   * final invoice of a finished job - raised AFTER the engagement was marked
   * Completed - defaulted to 0% markup while still billing that engagement's
   * receipts. On the reference figures ($2,116.31 of expenses at 12%) that is
   * $253.96 of contracted revenue dropped, with nothing on screen to flag it.
   */
  it("still carries the contracted markup once an engagement is not active", () => {
    for (const status of ["completed", "on_hold"]) {
      const map = suggestInvoiceDefaults([
        engagement({ status, expenseMarkupBps: 1200, defaultTermsNetDays: 45 }),
      ]);
      expect(map.get(CLIENT), `${status} engagement was dropped`).toEqual({
        markupBps: 1200,
        netDays: 45,
      });
    }
  });

  it("drops archived engagements, and only those", () => {
    const map = suggestInvoiceDefaults([
      engagement({ status: "archived", expenseMarkupBps: 9000 }),
    ]);
    expect(map.get(CLIENT)).toBeUndefined();

    const mixed = suggestInvoiceDefaults([
      engagement({ status: "archived", expenseMarkupBps: 9000, defaultTermsNetDays: 90 }),
      engagement({ status: "completed", expenseMarkupBps: 1200, defaultTermsNetDays: 30 }),
    ]);
    expect(mixed.get(CLIENT)).toEqual({ markupBps: 1200, netDays: 30 });
  });

  it("leaves a client with no engagement at the honest defaults", () => {
    const map = suggestInvoiceDefaults([]);
    expect(map.get(CLIENT) ?? DEFAULT_INVOICE_SUGGESTION).toEqual({
      markupBps: DEFAULT_EXPENSE_MARKUP_BPS,
      netDays: DEFAULT_TERMS_NET_DAYS,
    });
    // Never bill a markup nobody signed.
    expect(DEFAULT_INVOICE_SUGGESTION.markupBps).toBe(0);
  });

  it("respects terms the engagement actually agreed, short or zero", () => {
    // Seeding the fold with a constant is how a deliberate Net 0 ("due on
    // receipt") became Net 30 and an all-Net-15 client became Net 30.
    expect(
      suggestInvoiceDefaults([engagement({ defaultTermsNetDays: 0 })]).get(CLIENT)!
        .netDays,
    ).toBe(0);
    expect(
      suggestInvoiceDefaults([engagement({ defaultTermsNetDays: 15 })]).get(CLIENT)!
        .netDays,
    ).toBe(15);
  });
});
