import { describe, expect, it } from "vitest";

import {
  engagements,
  engagementStatusEnum,
  invoiceLineKindEnum,
  invoices,
  invoiceStatusEnum,
  paymentMethodEnum,
  timeEntries,
  TOTALLED_KINDS,
} from "@/lib/db/schema/invoicing";
import {
  DEFAULT_EXPENSE_MARKUP_BPS,
  DEFAULT_HOURLY_RATE_CENTS,
  DEFAULT_TERMS_NET_DAYS,
} from "@/lib/invoicing/settings";
import { INVOICE_STATUSES } from "@/lib/invoicing/status";
import { engagementStatuses } from "@/lib/validators/engagement";
import { invoiceLineKinds, paymentMethods } from "@/lib/validators/invoice";

/**
 * Anti-drift, in the spirit of tests/services.test.ts (which pins the service
 * catalog to the `service_type` pgEnum).
 *
 * A TypeScript union and a Postgres enum are two independent declarations of
 * the same fact. When they disagree, the failure is an insert that throws at
 * runtime on a value the type system swore was fine.
 */

describe("pgEnum <-> TypeScript union sync", () => {
  it("invoice_status matches INVOICE_STATUSES", () => {
    expect([...invoiceStatusEnum.enumValues].sort()).toEqual(
      [...INVOICE_STATUSES].sort(),
    );
  });

  it("engagement_status matches engagementStatuses", () => {
    expect([...engagementStatusEnum.enumValues].sort()).toEqual(
      [...engagementStatuses].sort(),
    );
  });

  it("invoice_line_kind matches invoiceLineKinds and TOTALLED_KINDS", () => {
    expect([...invoiceLineKindEnum.enumValues].sort()).toEqual(
      [...invoiceLineKinds].sort(),
    );
    // Every kind carries money. If a display-only kind is ever added, this
    // fails and forces a decision about the total_cents invariant.
    expect([...TOTALLED_KINDS].sort()).toEqual([...invoiceLineKindEnum.enumValues].sort());
  });

  it("payment_method matches paymentMethods", () => {
    expect([...paymentMethodEnum.enumValues].sort()).toEqual([...paymentMethods].sort());
  });
});

describe("column defaults match the settings constants", () => {
  it("the engagement hourly rate defaults to Alex's $350.00", () => {
    expect(DEFAULT_HOURLY_RATE_CENTS).toBe(35_000);
    expect(engagements.hourlyRateCents.default).toBe(DEFAULT_HOURLY_RATE_CENTS);
  });

  it("the expense markup defaults to ZERO - never bill a markup nobody signed", () => {
    expect(DEFAULT_EXPENSE_MARKUP_BPS).toBe(0);
    expect(engagements.expenseMarkupBps.default).toBe(DEFAULT_EXPENSE_MARKUP_BPS);
    expect(invoices.markupBps.default).toBe(DEFAULT_EXPENSE_MARKUP_BPS);
  });

  it("terms default to Net 30 on both the engagement and the invoice", () => {
    expect(DEFAULT_TERMS_NET_DAYS).toBe(30);
    expect(engagements.defaultTermsNetDays.default).toBe(DEFAULT_TERMS_NET_DAYS);
    expect(invoices.termsNetDays.default).toBe(DEFAULT_TERMS_NET_DAYS);
  });
});

describe("the money and hours storage rule is visible in the column names", () => {
  it("every monetary column is named _cents and is an integer", () => {
    const monetary = Object.values(invoices).filter(
      (c): c is { name: string; columnType: string } =>
        typeof c === "object" &&
        c !== null &&
        "name" in c &&
        typeof (c as { name: unknown }).name === "string" &&
        (c as { name: string }).name.endsWith("_cents"),
    );
    expect(monetary.length).toBeGreaterThan(8);
    for (const column of monetary) {
      expect(column.columnType, column.name).toBe("PgInteger");
    }
  });

  it("hours are stored as integer hundredths, never as a decimal", () => {
    expect(timeEntries.hoursHundredths.columnType).toBe("PgInteger");
    expect(invoices.laborHoursHundredths.columnType).toBe("PgInteger");
  });

  it("calendar dates are `date`, not `timestamp` - no instant, no drift", () => {
    expect(invoices.issueDate.columnType).toBe("PgDateString");
    expect(invoices.dueDate.columnType).toBe("PgDateString");
    expect(timeEntries.workDate.columnType).toBe("PgDateString");
  });
});
