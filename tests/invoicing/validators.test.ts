import { describe, expect, it } from "vitest";

import type { DraftLine } from "@/lib/invoicing/math";
import {
  billableClientSchema,
  clientInputSchema,
} from "@/lib/validators/client";
import { engagementInputSchema } from "@/lib/validators/engagement";
import { expenseInputSchema } from "@/lib/validators/expense";
import {
  assertIssuable,
  buildInvoiceSchema,
  invoiceDraftSchema,
  MAX_LINE_ITEMS,
  manualLineSchema,
  recordPaymentSchema,
} from "@/lib/validators/invoice";
import {
  bulkTimeEntrySchema,
  MAX_BULK_TIME_ENTRIES,
  timeEntryInputSchema,
} from "@/lib/validators/time-entry";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

describe("clientInputSchema", () => {
  const valid = { displayName: "Riverside Holdings", contactName: "Jane Doe" };

  it("accepts the minimum a phone call yields", () => {
    const result = clientInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.country).toBe("United States");
  });

  it("trims text and folds empty optional fields to undefined", () => {
    const result = clientInputSchema.safeParse({
      ...valid,
      displayName: "  Riverside Holdings  ",
      companyName: "",
      email: "",
      phone: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.displayName).toBe("Riverside Holdings");
      expect(result.data.companyName).toBeUndefined();
      expect(result.data.email).toBeUndefined();
      expect(result.data.phone).toBeUndefined();
    }
  });

  it("lowercases an email and rejects a malformed one", () => {
    const ok = clientInputSchema.safeParse({ ...valid, email: "  JANE@Example.COM " });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.email).toBe("jane@example.com");
    expect(clientInputSchema.safeParse({ ...valid, email: "nope" }).success).toBe(false);
  });

  it("carries a phoneConsent CHECKBOX only - never a client-supplied timestamp", () => {
    const parsed = clientInputSchema.safeParse({ ...valid, phoneConsent: true });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.phoneConsent).toBe(true);
      expect("consentAt" in parsed.data).toBe(false);
    }
    // A browser clock is not evidence: the action stamps the server time.
    expect(
      clientInputSchema.safeParse({ ...valid, phoneConsent: "yes" }).success,
    ).toBe(false);
  });

  it("does not require an address - that is the ISSUE gate's job", () => {
    expect(clientInputSchema.safeParse(valid).success).toBe(true);
  });
});

describe("billableClientSchema", () => {
  const complete = {
    contactName: "Jane Doe",
    streetLine1: "100 Main St",
    city: "Anytown",
    state: "ST",
    postalCode: "00000",
  };

  it("passes a complete bill-to block", () => {
    expect(billableClientSchema.safeParse(complete).success).toBe(true);
  });

  it("fails on any missing piece, naming the piece", () => {
    for (const key of Object.keys(complete) as Array<keyof typeof complete>) {
      const result = billableClientSchema.safeParse({ ...complete, [key]: "" });
      expect(result.success, key).toBe(false);
    }
  });
});

describe("engagementInputSchema", () => {
  const valid = {
    clientId: UUID_A,
    title: "Owner's Representation",
    hourlyRate: "200",
    markupPercent: "12",
    defaultTermsNetDays: 30,
    status: "active" as const,
  };

  it("parses raw dollar and percent strings into integers", () => {
    const result = engagementInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.hourlyRateCents).toBe(20_000);
      expect(result.data.expenseMarkupBps).toBe(1200);
      expect(Number.isInteger(result.data.hourlyRateCents)).toBe(true);
      expect(Number.isInteger(result.data.expenseMarkupBps)).toBe(true);
    }
  });

  it("accepts a fractional percent as exact basis points", () => {
    const result = engagementInputSchema.safeParse({ ...valid, markupPercent: "12.5" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.expenseMarkupBps).toBe(1250);
  });

  it("REFUSES a three-decimal rate rather than rounding it", () => {
    const result = engagementInputSchema.safeParse({ ...valid, hourlyRate: "200.005" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe("Use at most two decimal places.");
      expect(result.error.issues[0].path[0]).toBe("hourlyRate");
    }
  });

  it("rejects a markup over 100% and a negative rate", () => {
    expect(
      engagementInputSchema.safeParse({ ...valid, markupPercent: "101" }).success,
    ).toBe(false);
    expect(engagementInputSchema.safeParse({ ...valid, hourlyRate: "-5" }).success).toBe(
      false,
    );
  });

  it("rejects an end date before the start date", () => {
    const result = engagementInputSchema.safeParse({
      ...valid,
      startDate: "2026-08-01",
      endDate: "2026-07-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path[0]).toBe("endDate");
  });

  it("rejects a code with punctuation but accepts letters, digits and hyphens", () => {
    expect(engagementInputSchema.safeParse({ ...valid, code: "ENG-004" }).success).toBe(
      true,
    );
    expect(engagementInputSchema.safeParse({ ...valid, code: "ENG 004!" }).success).toBe(
      false,
    );
  });
});

describe("timeEntryInputSchema", () => {
  const valid = {
    engagementId: UUID_A,
    workDate: "2026-07-15",
    hours: "8.25",
    description: "Walked the site with the framing sub and logged open items.",
  };

  it("parses hours to integer hundredths", () => {
    const result = timeEntryInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.hoursHundredths).toBe(825);
      expect(result.data.rateCentsOverride).toBeNull();
      expect(result.data.billable).toBe(true);
    }
  });

  it("enforces quarter-hour steps with the message the form shows", () => {
    const result = timeEntryInputSchema.safeParse({ ...valid, hours: "8.3" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe(
        "Log time in quarter-hour steps (0.25).",
      );
    }
  });

  it("accepts the clock form", () => {
    const result = timeEntryInputSchema.safeParse({ ...valid, hours: "8:15" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.hoursHundredths).toBe(825);
  });

  it("rejects a date far in the future, which is how a mistyped year shows up", () => {
    const result = timeEntryInputSchema.safeParse({ ...valid, workDate: "2999-01-01" });
    expect(result.success).toBe(false);
  });

  it("rejects a description too short to bill against", () => {
    expect(timeEntryInputSchema.safeParse({ ...valid, description: "x" }).success).toBe(
      false,
    );
  });

  it("parses a rate override to cents", () => {
    const result = timeEntryInputSchema.safeParse({ ...valid, rateOverride: "100.00" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rateCentsOverride).toBe(10_000);
  });

  it("caps the bulk grid", () => {
    const entries = Array.from({ length: MAX_BULK_TIME_ENTRIES + 1 }, () => valid);
    expect(bulkTimeEntrySchema.safeParse({ entries }).success).toBe(false);
    expect(bulkTimeEntrySchema.safeParse({ entries: [valid] }).success).toBe(true);
    expect(bulkTimeEntrySchema.safeParse({ entries: [] }).success).toBe(false);
  });
});

describe("expenseInputSchema", () => {
  const valid = {
    engagementId: UUID_A,
    expenseDate: "2026-07-02",
    description: "Travel insurance for the site inspection trip.",
    amount: "118.40",
  };

  it("parses the amount to cents and defaults markup to applying", () => {
    const result = expenseInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.amountCents).toBe(11_840);
      expect(result.data.markupApplies).toBe(true);
      expect(result.data.receipts).toEqual([]);
    }
  });

  it("allows a NEGATIVE amount, so a vendor refund is a row not a deletion", () => {
    const result = expenseInputSchema.safeParse({ ...valid, amount: "-118.40" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.amountCents).toBe(-11_840);
  });

  it("rejects a zero amount, which is always a data-entry mistake", () => {
    const result = expenseInputSchema.safeParse({ ...valid, amount: "0" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path[0]).toBe("amount");
  });

  it("rejects a receipt with a disallowed content type", () => {
    const receipt = {
      filename: "receipt.gif",
      contentType: "image/gif",
      byteSize: 1000,
      dataBase64: "aGVsbG8=",
    };
    expect(
      expenseInputSchema.safeParse({ ...valid, receipts: [receipt] }).success,
    ).toBe(false);
  });
});

describe("invoiceDraftSchema", () => {
  const valid = {
    clientId: UUID_A,
    title: "Owner's representation - phase 2",
    termsNetDays: 30,
    markupPercent: "12",
  };

  it("maps markupPercent to markupBps", () => {
    const result = invoiceDraftSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.markupBps).toBe(1200);
  });

  it("requires an https pay link if one is given at all", () => {
    expect(
      invoiceDraftSchema.safeParse({ ...valid, payUrl: "http://pay.example.com" })
        .success,
    ).toBe(false);
    expect(
      invoiceDraftSchema.safeParse({ ...valid, payUrl: "https://pay.example.com" })
        .success,
    ).toBe(true);
    expect(invoiceDraftSchema.safeParse({ ...valid, payUrl: "" }).success).toBe(true);
  });

  it("rejects terms beyond a year", () => {
    expect(invoiceDraftSchema.safeParse({ ...valid, termsNetDays: 400 }).success).toBe(
      false,
    );
    expect(invoiceDraftSchema.safeParse({ ...valid, termsNetDays: 0 }).success).toBe(
      true,
    );
  });
});

describe("buildInvoiceSchema", () => {
  const base = { invoiceId: UUID_A, clientId: UUID_B };

  it("requires at least one selection", () => {
    expect(
      buildInvoiceSchema.safeParse({ ...base, timeEntryIds: [], expenseIds: [] })
        .success,
    ).toBe(false);
    expect(
      buildInvoiceSchema.safeParse({ ...base, timeEntryIds: [UUID_A], expenseIds: [] })
        .success,
    ).toBe(true);
  });

  it("rejects the same source selected twice", () => {
    const result = buildInvoiceSchema.safeParse({
      ...base,
      timeEntryIds: [UUID_A, UUID_A],
      expenseIds: [],
    });
    expect(result.success).toBe(false);
  });

  it("caps the selection", () => {
    const ids = Array.from({ length: MAX_LINE_ITEMS + 1 }, (_, i) =>
      `1111111${String(i).padStart(4, "0")}-1111-4111-8111-111111111111`.slice(0, 36),
    );
    const result = buildInvoiceSchema.safeParse({
      ...base,
      timeEntryIds: ids,
      expenseIds: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("manualLineSchema", () => {
  const base = { invoiceId: UUID_A, kind: "discount" as const, label: "Goodwill" };

  it("requires a discount to be negative", () => {
    expect(manualLineSchema.safeParse({ ...base, amount: "250" }).success).toBe(false);
    const ok = manualLineSchema.safeParse({ ...base, amount: "-250" });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.amountCents).toBe(-25_000);
  });

  it("allows an adjustment in either direction", () => {
    for (const amount of ["250", "-250"]) {
      expect(
        manualLineSchema.safeParse({ ...base, kind: "adjustment", amount }).success,
        amount,
      ).toBe(true);
    }
  });

  it("rejects zero", () => {
    expect(
      manualLineSchema.safeParse({ ...base, kind: "adjustment", amount: "0" }).success,
    ).toBe(false);
  });
});

describe("recordPaymentSchema", () => {
  const valid = {
    invoiceId: UUID_A,
    receivedDate: "2026-08-01",
    amount: "5,000.00",
    method: "check" as const,
  };

  it("parses the amount to cents", () => {
    const result = recordPaymentSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.amountCents).toBe(500_000);
  });

  it("allows a NEGATIVE payment, so a bounced check is a reversal row", () => {
    const result = recordPaymentSchema.safeParse({ ...valid, amount: "-5000" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.amountCents).toBe(-500_000);
  });

  it("rejects zero and an unknown method", () => {
    expect(recordPaymentSchema.safeParse({ ...valid, amount: "0" }).success).toBe(false);
    expect(recordPaymentSchema.safeParse({ ...valid, method: "crypto" }).success).toBe(
      false,
    );
  });
});

describe("assertIssuable", () => {
  const line: DraftLine = {
    sortOrder: 10,
    kind: "labor",
    groupKey: "labor:x",
    groupLabel: "Work",
    lineDate: "2026-08-01",
    description: "Site visit.",
    quantityHundredths: 100,
    unitLabel: "hr",
    unitRateCents: 20_000,
    amountCents: 20_000,
    engagementId: null,
    sourceTimeEntryId: null,
    sourceExpenseId: null,
  };

  const draft = {
    status: "draft" as const,
    issueDate: "2026-08-04",
    termsNetDays: 30,
    markupBps: 0,
    markupBaseCents: 0,
    paymentInstructions: "Checks payable to Acme Construction.",
  };

  const client = {
    contactName: "Jane Doe",
    streetLine1: "100 Main St",
    city: "Anytown",
    state: "ST",
    postalCode: "00000",
    email: "jane@example.com",
  };

  it("passes a complete draft with no blockers or warnings", () => {
    const check = assertIssuable(draft, client, [line]);
    expect(check.ok).toBe(true);
    expect(check.blockers).toEqual([]);
    expect(check.warnings).toEqual([]);
  });

  it("blocks an invoice with no lines", () => {
    const check = assertIssuable(draft, client, []);
    expect(check.ok).toBe(false);
    expect(check.blockers).toContain("Add at least one line before issuing.");
  });

  it("blocks on an incomplete bill-to address, naming what is missing", () => {
    const check = assertIssuable(draft, { ...client, postalCode: null }, [line]);
    expect(check.ok).toBe(false);
    expect(check.blockers).toContain("Add the billing ZIP code.");
  });

  it("blocks re-issuing an invoice that has already left draft", () => {
    const check = assertIssuable({ ...draft, status: "issued" }, client, [line]);
    expect(check.ok).toBe(false);
    expect(check.blockers.join(" ")).toMatch(/already issued/);
  });

  it("blocks a markup outside 0-100%", () => {
    expect(assertIssuable({ ...draft, markupBps: 10_001 }, client, [line]).ok).toBe(
      false,
    );
    expect(assertIssuable({ ...draft, markupBps: -1 }, client, [line]).ok).toBe(false);
  });

  it("WARNS but does not block when payment instructions are empty", () => {
    const check = assertIssuable({ ...draft, paymentInstructions: "" }, client, [line]);
    expect(check.ok).toBe(true);
    expect(check.warnings.join(" ")).toMatch(/No payment instructions/);
  });

  it("WARNS but does not block when the client has no email", () => {
    const check = assertIssuable(draft, { ...client, email: null }, [line]);
    expect(check.ok).toBe(true);
    expect(check.warnings.join(" ")).toMatch(/cannot be emailed/);
  });

  it("blocks when the lines do not add up to the total", () => {
    // A line whose amount disagrees with its own quantity x rate is fine (the
    // amount is the truth); a MARKUP base that cannot be reconciled is not.
    const broken: DraftLine = { ...line, amountCents: Number.NaN };
    const check = assertIssuable(draft, client, [broken]);
    expect(check.ok).toBe(false);
    expect(check.blockers).toContain("The invoice total does not match its lines.");
  });
});
