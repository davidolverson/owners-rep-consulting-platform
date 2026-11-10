import { describe, expect, it } from "vitest";

import {
  assertTransition,
  canTransition,
  daysPastDue,
  INVOICE_STATUSES,
  type InvoiceStatus,
  isFrozen,
  isInvoiceStatus,
  isOverdue,
  statusAfterPayment,
  STATUS_LABELS,
  TRANSITIONS,
} from "@/lib/invoicing/status";

describe("isInvoiceStatus", () => {
  it("accepts every valid status", () => {
    for (const s of INVOICE_STATUSES) expect(isInvoiceStatus(s)).toBe(true);
  });

  it("rejects unknown strings, casing, empties and nullish", () => {
    for (const s of ["sent", "overdue", "DRAFT", "Draft", "", "partially paid"]) {
      expect(isInvoiceStatus(s), s).toBe(false);
    }
    expect(isInvoiceStatus(undefined)).toBe(false);
    expect(isInvoiceStatus(null)).toBe(false);
  });

  it("has a label for every status and no orphan labels", () => {
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...INVOICE_STATUSES].sort());
  });

  it("does NOT contain 'sent' or 'overdue' - both are derived, not states", () => {
    expect(INVOICE_STATUSES).not.toContain("sent");
    expect(INVOICE_STATUSES).not.toContain("overdue");
  });
});

describe("the transition matrix", () => {
  const legal: Array<[InvoiceStatus, InvoiceStatus]> = [
    ["draft", "issued"],
    ["draft", "void"],
    ["issued", "partially_paid"],
    ["issued", "paid"],
    ["issued", "void"],
    ["partially_paid", "paid"],
    ["partially_paid", "issued"],
    ["partially_paid", "void"],
    ["paid", "partially_paid"],
    ["paid", "void"],
  ];

  it("allows exactly the ten legal transitions and nothing else", () => {
    const allowed = new Set(legal.map(([f, t]) => `${f}->${t}`));
    for (const from of INVOICE_STATUSES) {
      for (const to of INVOICE_STATUSES) {
        expect(canTransition(from, to), `${from}->${to}`).toBe(
          allowed.has(`${from}->${to}`),
        );
      }
    }
  });

  it("never lets anything return to draft - a burned number cannot be un-burned", () => {
    for (const from of INVOICE_STATUSES) {
      expect(canTransition(from, "draft"), from).toBe(false);
    }
  });

  it("treats void as terminal", () => {
    expect(TRANSITIONS.void).toEqual([]);
    for (const to of INVOICE_STATUSES) {
      expect(canTransition("void", to), to).toBe(false);
    }
  });

  it("has no self-transitions", () => {
    for (const s of INVOICE_STATUSES) expect(canTransition(s, s), s).toBe(false);
  });

  it("allows paid -> partially_paid, because checks bounce", () => {
    expect(canTransition("paid", "partially_paid")).toBe(true);
  });

  it("assertTransition throws on an illegal move and names what is allowed", () => {
    expect(() => assertTransition("draft", "issued")).not.toThrow();
    expect(() => assertTransition("issued", "draft")).toThrow(
      /Illegal invoice transition: issued -> draft/,
    );
    expect(() => assertTransition("void", "paid")).toThrow(/void is terminal/);
  });
});

describe("statusAfterPayment", () => {
  it("derives paid only when the money is actually there", () => {
    expect(statusAfterPayment("issued", 10_000, 10_000)).toBe("paid");
    expect(statusAfterPayment("issued", 10_000, 12_000)).toBe("paid");
    expect(statusAfterPayment("issued", 10_000, 4_000)).toBe("partially_paid");
    expect(statusAfterPayment("partially_paid", 10_000, 10_000)).toBe("paid");
  });

  it("falls back to issued when payments net out to nothing (a bounced check)", () => {
    expect(statusAfterPayment("paid", 10_000, 0)).toBe("issued");
    expect(statusAfterPayment("partially_paid", 10_000, -500)).toBe("issued");
  });

  it("never reads a zero-total invoice as paid off the back of no payments", () => {
    // Otherwise an empty invoice would silently claim to be settled.
    expect(statusAfterPayment("issued", 0, 0)).toBe("issued");
  });

  it("refuses to record a payment against a draft or a void", () => {
    expect(() => statusAfterPayment("draft", 10_000, 10_000)).toThrow();
    expect(() => statusAfterPayment("void", 10_000, 10_000)).toThrow();
  });
});

describe("isOverdue", () => {
  const today = "2026-08-04";

  it("is true only once the due date has passed", () => {
    expect(isOverdue({ status: "issued", dueDate: "2026-08-03" }, today)).toBe(true);
    expect(isOverdue({ status: "partially_paid", dueDate: "2026-07-01" }, today)).toBe(
      true,
    );
  });

  it("is FALSE on the due date itself - Net 30 means due at end of day", () => {
    expect(isOverdue({ status: "issued", dueDate: today }, today)).toBe(false);
  });

  it("is false for future dates and for a missing due date", () => {
    expect(isOverdue({ status: "issued", dueDate: "2026-08-05" }, today)).toBe(false);
    expect(isOverdue({ status: "issued", dueDate: null }, today)).toBe(false);
  });

  it("is never true for a draft, a paid invoice, or a void", () => {
    for (const status of ["draft", "paid", "void"] as const) {
      expect(isOverdue({ status, dueDate: "2020-01-01" }, today), status).toBe(false);
    }
  });

  it("crosses a year boundary correctly, because ISO strings compare in order", () => {
    expect(isOverdue({ status: "issued", dueDate: "2025-12-31" }, "2026-01-01")).toBe(
      true,
    );
    expect(isOverdue({ status: "issued", dueDate: "2026-01-01" }, "2025-12-31")).toBe(
      false,
    );
  });
});

describe("daysPastDue", () => {
  it("counts days once past due and clamps at zero before that", () => {
    expect(daysPastDue("2026-07-26", "2026-08-25")).toBe(30);
    expect(daysPastDue("2026-08-04", "2026-08-04")).toBe(0);
    expect(daysPastDue("2026-09-01", "2026-08-04")).toBe(0);
  });
});

describe("isFrozen", () => {
  it("freezes everything financial the moment an invoice leaves draft", () => {
    expect(isFrozen("draft")).toBe(false);
    for (const s of ["issued", "partially_paid", "paid", "void"] as const) {
      expect(isFrozen(s), s).toBe(true);
    }
  });
});
