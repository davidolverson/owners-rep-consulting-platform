import { describe, expect, it } from "vitest";

import { bookingStatusEnum } from "@/lib/db/schema/scheduling";
import { bookingKinds, SLOT_INTERVAL_MINUTES } from "@/lib/scheduling/settings";
import {
  availabilityExceptionSchema,
  availabilityRuleSchema,
  bookingInputSchema,
  bookingStatuses,
} from "@/lib/validators/booking";

/**
 * lib/validators/booking.ts duplicates its enum member lists rather than
 * importing them from the schema, because the schema module pulls in drizzle
 * and this validator is bundled to the client. That duplication is only safe
 * while something asserts the two agree, which is what the first test is.
 */

function valid(over: Record<string, unknown> = {}) {
  return {
    slotDate: "2026-08-04",
    startMinute: 840,
    kindSlug: "consultation-60",
    fullName: "Dana Reed",
    email: "dana@example.com",
    phone: "(555) 555-0142",
    ...over,
  };
}

describe("enum agreement with the database", () => {
  it("booking statuses match the pgEnum exactly", () => {
    expect([...bookingStatuses].sort()).toEqual([...bookingStatusEnum.enumValues].sort());
  });

  it("every booking kind slug is accepted by the schema", () => {
    for (const kind of bookingKinds) {
      const result = bookingInputSchema.safeParse(valid({ kindSlug: kind.slug }));
      expect(result.success, `${kind.slug} rejected`).toBe(true);
    }
  });

  it("every booking kind is a whole number of grid steps", () => {
    // A 45-minute appointment on a 30-minute grid produces ends that no
    // subsequent slot can start on, which silently strands half the day.
    for (const kind of bookingKinds) {
      expect(kind.durationMinutes % SLOT_INTERVAL_MINUTES, kind.slug).toBe(0);
    }
  });
});

describe("bookingInputSchema", () => {
  it("accepts a well-formed booking", () => {
    expect(bookingInputSchema.safeParse(valid()).success).toBe(true);
  });

  it("rejects a start that is not on the 30-minute grid", () => {
    // Only the picker can produce a start, so an off-grid value is a tampered
    // payload, not a user mistake.
    expect(bookingInputSchema.safeParse(valid({ startMinute: 847 })).success).toBe(false);
    expect(bookingInputSchema.safeParse(valid({ startMinute: 845 })).success).toBe(false);
    expect(bookingInputSchema.safeParse(valid({ startMinute: 870 })).success).toBe(true);
  });

  it("rejects a start outside a real day", () => {
    expect(bookingInputSchema.safeParse(valid({ startMinute: -30 })).success).toBe(false);
    expect(bookingInputSchema.safeParse(valid({ startMinute: 1440 })).success).toBe(false);
  });

  it("rejects a date that is not a real calendar day", () => {
    for (const bad of ["2026-02-30", "2026-13-01", "08/04/2026", "2026-8-4", ""]) {
      expect(
        bookingInputSchema.safeParse(valid({ slotDate: bad })).success,
        `${bad} accepted`,
      ).toBe(false);
    }
  });

  it("rejects an unknown appointment length", () => {
    expect(bookingInputSchema.safeParse(valid({ kindSlug: "consultation-45" })).success).toBe(
      false,
    );
  });

  it("accepts the phone formats a real person types", () => {
    for (const phone of [
      "(555) 555-0142",
      "555-555-0142",
      "555.555.0142",
      "+1 555 555 0142",
      "5555550142",
    ]) {
      expect(
        bookingInputSchema.safeParse(valid({ phone })).success,
        `${phone} rejected`,
      ).toBe(true);
    }
  });

  it("rejects a phone with letters in it", () => {
    expect(bookingInputSchema.safeParse(valid({ phone: "call me" })).success).toBe(false);
  });

  it("never requires the consent tick", () => {
    // Consent may not be a condition of service. An unticked booking is valid
    // and is stored call-only.
    const withoutConsent = bookingInputSchema.safeParse(valid());
    expect(withoutConsent.success).toBe(true);
    expect(bookingInputSchema.safeParse(valid({ phoneConsent: false })).success).toBe(true);
    expect(bookingInputSchema.safeParse(valid({ phoneConsent: true })).success).toBe(true);
  });

  it("does not accept a consent timestamp from the browser", () => {
    // A browser clock is not evidence. The server generates it; there is no
    // field here that could carry one.
    const parsed = bookingInputSchema.parse(valid({ phoneConsent: true }));
    expect(parsed).not.toHaveProperty("consentAt");
  });

  it("treats topic and location as optional", () => {
    expect(bookingInputSchema.safeParse(valid({ topic: undefined })).success).toBe(true);
    expect(
      bookingInputSchema.safeParse(valid({ projectLocation: undefined })).success,
    ).toBe(true);
  });

  it("bounds the free text so a paste cannot blow past the column", () => {
    expect(bookingInputSchema.safeParse(valid({ topic: "x".repeat(2001) })).success).toBe(
      false,
    );
    expect(
      bookingInputSchema.safeParse(valid({ projectLocation: "x".repeat(201) })).success,
    ).toBe(false);
  });

  it("requires a name and a real email", () => {
    expect(bookingInputSchema.safeParse(valid({ fullName: "" })).success).toBe(false);
    expect(bookingInputSchema.safeParse(valid({ email: "not-an-email" })).success).toBe(
      false,
    );
  });
});

describe("availabilityRuleSchema", () => {
  it("accepts a normal working day", () => {
    expect(
      availabilityRuleSchema.safeParse({ weekday: 2, startMinute: 540, endMinute: 1020 })
        .success,
    ).toBe(true);
  });

  it("accepts an end of midnight", () => {
    expect(
      availabilityRuleSchema.safeParse({ weekday: 5, startMinute: 1020, endMinute: 1440 })
        .success,
    ).toBe(true);
  });

  it("rejects an inverted or empty window", () => {
    expect(
      availabilityRuleSchema.safeParse({ weekday: 2, startMinute: 1020, endMinute: 540 })
        .success,
    ).toBe(false);
    expect(
      availabilityRuleSchema.safeParse({ weekday: 2, startMinute: 540, endMinute: 540 })
        .success,
    ).toBe(false);
  });

  it("rejects a weekday outside 0-6", () => {
    expect(
      availabilityRuleSchema.safeParse({ weekday: 7, startMinute: 540, endMinute: 600 })
        .success,
    ).toBe(false);
  });
});

describe("availabilityExceptionSchema", () => {
  it("accepts a whole day off", () => {
    expect(
      availabilityExceptionSchema.safeParse({
        exceptionDate: "2026-11-26",
        opens: false,
        startMinute: null,
        endMinute: null,
      }).success,
    ).toBe(true);
  });

  it("accepts a partial block and an added window", () => {
    expect(
      availabilityExceptionSchema.safeParse({
        exceptionDate: "2026-08-04",
        opens: false,
        startMinute: 720,
        endMinute: 780,
      }).success,
    ).toBe(true);
    expect(
      availabilityExceptionSchema.safeParse({
        exceptionDate: "2026-08-08",
        opens: true,
        startMinute: 540,
        endMinute: 720,
      }).success,
    ).toBe(true);
  });

  it("refuses an 'open the whole day' record", () => {
    // Mirrors the availability_exceptions_open_needs_window CHECK constraint:
    // adding availability has to say which minutes.
    expect(
      availabilityExceptionSchema.safeParse({
        exceptionDate: "2026-08-08",
        opens: true,
        startMinute: null,
        endMinute: null,
      }).success,
    ).toBe(false);
  });

  it("refuses a half-specified window", () => {
    expect(
      availabilityExceptionSchema.safeParse({
        exceptionDate: "2026-08-08",
        opens: false,
        startMinute: 540,
        endMinute: null,
      }).success,
    ).toBe(false);
  });

  it("refuses a date that is not real", () => {
    expect(
      availabilityExceptionSchema.safeParse({
        exceptionDate: "2026-02-30",
        opens: false,
        startMinute: null,
        endMinute: null,
      }).success,
    ).toBe(false);
  });
});
