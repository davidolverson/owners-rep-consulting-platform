import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { DEFAULT_BOOKING_KIND } from "@/lib/scheduling/settings";
import { bookingInputSchema } from "@/lib/validators/booking";

/**
 * BOOK-001. The whole funnel points at this form, and it could not submit.
 *
 * The slot is chosen with buttons in steps 01-03, which are component state,
 * not registered inputs. react-hook-form therefore validated its own untouched
 * defaults - `slotDate: ""` - on every submission, `isoDate` rejected the empty
 * string, and `handleSubmit` refused to call `onSubmit`. No server action ran
 * and no booking row was ever written.
 *
 * It was SILENT because the form renders a FieldErrorText for fullName, email,
 * phone, projectLocation and topic, and none for slotDate. There was no input
 * for the message to sit under, so the button simply did nothing. That is the
 * part worth guarding: a validation failure with no render target is invisible,
 * and invisible is how this survived a release-readiness pass.
 *
 * Two independent sessions found and fixed this the same day and wrote separate
 * guards for it. Both are kept, because they fail for different reasons: the
 * schema check below proves WHY the sync is required without reading the
 * component at all, and the source checks prove the sync is actually present.
 */

const picker = readFileSync(
  join(process.cwd(), "components/scheduling/booking-picker.tsx"),
  "utf8",
);

describe("booking picker binds the chosen slot to the validated form state", () => {
  it("rejects the picker's own defaults, which is why the sync has to exist", () => {
    // Verbatim from useForm({ defaultValues }) in booking-picker.tsx, with the
    // text fields filled the way a real visitor fills them.
    const untouchedDefaults = {
      slotDate: "",
      startMinute: 0,
      kindSlug: DEFAULT_BOOKING_KIND,
      fullName: "Dana Reyes",
      email: "dana@example.com",
      phone: "5555550142",
      phoneConsent: false,
      topic: "",
      projectLocation: "",
      meetingPreference: "phone" as const,
    };

    const result = bookingInputSchema.safeParse(untouchedDefaults);
    expect(result.success, "defaults must not validate, or this test proves nothing").toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path.join("."))).toContain("slotDate");
    }

    // Control: the identical object with a real slot passes. Without this the
    // assertion above is satisfied by a schema that rejects everything.
    const withSlot = bookingInputSchema.safeParse({
      ...untouchedDefaults,
      slotDate: "2026-08-17",
      startMinute: 600,
    });
    expect(withSlot.success, "the schema itself must accept a real booking").toBe(true);
  });

  it("mirrors the chosen date, time and length from component state", () => {
    expect(picker).toMatch(/setValue\(\s*["']slotDate["']\s*,\s*selectedDate/);
    expect(picker).toMatch(/setValue\(\s*["']startMinute["']\s*,\s*selectedStart/);
    expect(picker).toMatch(/setValue\(\s*["']kindSlug["']\s*,\s*kindSlug/);
  });

  it("keeps the sync inside a useEffect so a late change still updates", () => {
    const at = picker.indexOf('setValue("slotDate"');
    expect(at, "slotDate is never written into form state").toBeGreaterThan(-1);
    expect(picker.slice(Math.max(0, at - 400), at)).toContain("useEffect");
  });

  it("gives the slot fields somewhere to render an error", () => {
    // Each of these is validated and has no input of its own. If none of them
    // can render, a future regression goes silent again.
    expect(picker).toMatch(/errors\.slotDate/);
    expect(picker).toMatch(/errors\.startMinute/);
    expect(picker).toMatch(/errors\.kindSlug/);
  });
});

describe("inquiry is reachable when the calendar is empty", () => {
  const header = readFileSync(
    join(process.cwd(), "components/marketing/site-header.tsx"),
    "utf8",
  );

  it("puts Inquiry in the shared links array, so desktop and mobile both get it", () => {
    expect(header).toContain('href: "/consulting/inquiry"');
    expect(header).toContain('label: "Inquiry"');
  });

  it("closes the mobile drawer on Escape", () => {
    expect(header).toContain('event.key !== "Escape"');
    expect(header).toContain('addEventListener("keydown"');
  });

  it("closes the mobile drawer on a tap outside it", () => {
    expect(header).toContain('addEventListener("pointerdown"');
  });
});
