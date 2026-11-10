import { z } from "zod";

import { bookingKinds } from "@/lib/scheduling/settings";
import { isIsoDate } from "@/lib/invoicing/dates";

/**
 * Booking form contract. Same shape discipline as lib/validators/lead.ts:
 * no `.default()` anywhere, because z.infer returns the OUTPUT type and a
 * defaulted field is required going in and optional coming out, which desyncs
 * the inferred type from what react-hook-form resolves against.
 *
 * This module must stay free of drizzle imports - it is bundled to the client.
 * The enum member lists are duplicated from lib/db/schema/scheduling.ts and
 * tests/validators/booking.test.ts asserts the two agree.
 */

// Same permissive US phone rule as the lead form. Formatting is a display
// concern; rejecting "(555) 010-0100" because of the parentheses loses a client.
const phoneRegex = /^[+()\-.\s\d]{7,32}$/;

export const meetingPreferences = ["phone", "video", "on_site"] as const;
export type MeetingPreference = (typeof meetingPreferences)[number];

export const meetingPreferenceLabels: Record<MeetingPreference, string> = {
  phone: "Phone call",
  video: "Video call",
  on_site: "On site, at the property",
};

export const bookingStatuses = [
  "confirmed",
  "completed",
  "cancelled",
  "no_show",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const bookingStatusLabels: Record<BookingStatus, string> = {
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No show",
};

const kindSlugs = bookingKinds.map((k) => k.slug) as [string, ...string[]];

/** A calendar date that really exists. Rejects 2026-02-30 the way Postgres would. */
const isoDate = z
  .string()
  .refine(isIsoDate, "Pick a date from the calendar.");

/**
 * Minutes from local midnight. Bounded to a real day AND to the 30-minute grid:
 * a start of 9:07 could never have come from the picker, so it is a tampered
 * payload and gets refused here rather than stored.
 */
const startMinute = z
  .number()
  .int()
  .min(0)
  .max(1439)
  .refine((m) => m % 30 === 0, "That is not a time we offer.");

export const bookingInputSchema = z.object({
  // ---- The slot ----------------------------------------------------------
  slotDate: isoDate,
  startMinute,
  kindSlug: z.enum(kindSlugs, {
    message: "Choose how long you need.",
  }),

  // ---- The person --------------------------------------------------------
  fullName: z
    .string()
    .trim()
    .min(2, "Please tell us your name.")
    .max(120, "That name is too long."),
  email: z
    .string()
    .trim()
    .email("Please enter an email we can send the confirmation to.")
    .max(255),
  phone: z
    .string()
    .trim()
    .min(7, "Please enter a phone number we can reach you at.")
    .max(32)
    .regex(phoneRegex, "Please enter a phone number we can reach you at."),

  /**
   * The TCPA tick. Optional, never required, and a booking is never refused for
   * its absence - consent cannot be a condition of service. Its only job is to
   * decide whether the stored row is textable or call-only. The TIMESTAMP is
   * generated server-side; nothing here accepts one from a browser.
   */
  phoneConsent: z.boolean().optional(),

  // ---- The conversation --------------------------------------------------
  topic: z
    .string()
    .trim()
    .max(2000, "Please keep this under 2000 characters.")
    .optional(),
  projectLocation: z.string().trim().max(200).optional(),
  meetingPreference: z.enum(meetingPreferences).optional(),
  source: z.string().trim().max(120).optional(),

  // ---- Anti-spam, mirroring the lead form --------------------------------
  _honeypot: z.string().max(200).optional(),
  _formLoadedAt: z.number().int().positive().optional(),
});

export type BookingInput = z.infer<typeof bookingInputSchema>;

/** What the client's own /b/<token> page may change. Deliberately tiny. */
export const bookingCancelSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

// ---- Admin-side ------------------------------------------------------------

export const availabilityRuleSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    /** 1440 is legal and means midnight. */
    endMinute: z.number().int().min(1).max(1440),
    active: z.boolean().optional(),
    label: z.string().trim().max(120).optional(),
  })
  .refine((r) => r.startMinute < r.endMinute, {
    message: "The end time has to be after the start time.",
    path: ["endMinute"],
  });

export type AvailabilityRuleInput = z.infer<typeof availabilityRuleSchema>;

export const availabilityExceptionSchema = z
  .object({
    exceptionDate: isoDate,
    opens: z.boolean(),
    startMinute: z.number().int().min(0).max(1439).nullable().optional(),
    endMinute: z.number().int().min(1).max(1440).nullable().optional(),
    reason: z.string().trim().max(160).optional(),
  })
  .refine(
    (e) =>
      (e.startMinute == null && e.endMinute == null) ||
      (e.startMinute != null && e.endMinute != null && e.startMinute < e.endMinute),
    {
      message: "Give both a start and an end, or neither for the whole day.",
      path: ["endMinute"],
    },
  )
  .refine((e) => !e.opens || (e.startMinute != null && e.endMinute != null), {
    // Mirrors the availability_exceptions_open_needs_window CHECK constraint.
    message: "An added window needs a start and an end.",
    path: ["startMinute"],
  });

export type AvailabilityExceptionInput = z.infer<typeof availabilityExceptionSchema>;
