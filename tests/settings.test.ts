import { describe, expect, it } from "vitest";

import { engagements } from "@/lib/db/schema/invoicing";
import { DEFAULT_HOURLY_RATE_CENTS } from "@/lib/invoicing/settings";
import {
  MAX_HOURLY_RATE_CENTS,
  MIN_HOURLY_RATE_CENTS,
  settingsInputSchema,
} from "@/lib/validators/settings";

describe("settingsInputSchema", () => {
  it("parses a raw dollar string into cents", () => {
    const result = settingsInputSchema.safeParse({ hourlyRate: "350" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.hourlyRate).toBe(35_000);
  });

  it("parses a decimal dollar string into exact cents", () => {
    const result = settingsInputSchema.safeParse({ hourlyRate: "349.99" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.hourlyRate).toBe(34_999);
  });

  it("REFUSES a three-decimal rate rather than rounding it", () => {
    const result = settingsInputSchema.safeParse({ hourlyRate: "350.005" });
    expect(result.success).toBe(false);
  });

  it("refuses a rate below the sanity floor", () => {
    const result = settingsInputSchema.safeParse({ hourlyRate: "0.50" });
    expect(result.success).toBe(false);
  });

  it("refuses a rate above the sanity ceiling", () => {
    const result = settingsInputSchema.safeParse({ hourlyRate: "5000" });
    expect(result.success).toBe(false);
  });

  it("accepts the boundary values", () => {
    const min = settingsInputSchema.safeParse({
      hourlyRate: (MIN_HOURLY_RATE_CENTS / 100).toFixed(2),
    });
    const max = settingsInputSchema.safeParse({
      hourlyRate: (MAX_HOURLY_RATE_CENTS / 100).toFixed(2),
    });
    expect(min.success).toBe(true);
    expect(max.success).toBe(true);
  });

  it("refuses garbage input", () => {
    expect(settingsInputSchema.safeParse({ hourlyRate: "free" }).success).toBe(
      false,
    );
    expect(
      settingsInputSchema.safeParse({ hourlyRate: "-350" }).success,
    ).toBe(false);
  });
});

describe("the published rate default", () => {
  it("is $350.00, matching the engagements column default", () => {
    expect(DEFAULT_HOURLY_RATE_CENTS).toBe(35_000);
    expect(engagements.hourlyRateCents.default).toBe(DEFAULT_HOURLY_RATE_CENTS);
  });
});
