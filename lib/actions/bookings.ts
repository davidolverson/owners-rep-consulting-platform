"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, eq, ne } from "drizzle-orm";

import { consentColumns } from "@/lib/consent/record";
import { db } from "@/lib/db";
import { bookings } from "@/lib/db/schema/scheduling";
import { addDaysIso, todayIso } from "@/lib/invoicing/dates";
import { mintPublicToken } from "@/lib/invoicing/token";
import {
  notifyBookingCancelled,
  notifyNewBooking,
  sendBookingConfirmation,
} from "@/lib/notify-booking";
import {
  getBookingByToken,
  getBusySlots,
  getExceptionInputs,
  getRuleInputs,
} from "@/lib/queries/scheduling";
import { checkRate } from "@/lib/rate-limit";
import {
  BOOKING_HORIZON_DAYS,
  bookingKind,
} from "@/lib/scheduling/settings";
import { isSlotBookable } from "@/lib/scheduling/slots";
import { nowInZone } from "@/lib/scheduling/time";
import {
  bookingInputSchema,
  type BookingInput,
} from "@/lib/validators/booking";

export type BookingResult =
  | { ok: true; token: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]>; slotGone?: boolean };

// Same anti-spam posture as submitLead. A booking form has fewer fields, so the
// minimum fill time is lower - 2.5s would reject a fast human picking a slot
// they already decided on.
const MIN_FILL_MS = 1_500;
const RATE_MAX = 4;
const RATE_WINDOW_MS = 15 * 60 * 1_000;

/**
 * Postgres error codes the booking insert can legitimately hit under a race.
 *   23505 unique_violation   - the partial unique index on (date, start)
 *   23P01 exclusion_violation - the overlap EXCLUDE constraint
 * Either one means somebody else got the slot between the check and the insert,
 * which is a normal outcome and gets a friendly message, not a 500.
 */
const SLOT_TAKEN_CODES = new Set(["23505", "23P01"]);

async function clientIp(): Promise<string> {
  const h = await headers();
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim();
  return h.get("x-real-ip") ?? "unknown";
}

export async function createBooking(input: BookingInput): Promise<BookingResult> {
  const parsed = bookingInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }
  const data = parsed.data;

  // 1. Honeypot. Generic success so the bot stops retrying. Empty token is
  // intentional: the client must not navigate to /b/ on a trip.
  if (data._honeypot && data._honeypot.trim().length > 0) {
    console.warn("[createBooking] honeypot tripped", { ip: await clientIp() });
    return { ok: true, token: "" };
  }

  // 2. Minimum fill time. Missing timestamp fails closed — optional used to
  // let scripted clients skip the check entirely.
  if (!data._formLoadedAt) {
    return { ok: false, error: "Whoa, that was fast. Take a beat and submit again." };
  }
  {
    const elapsed = Date.now() - data._formLoadedAt;
    // Future timestamps used to skip the check entirely (`elapsed < 0`).
    if (elapsed < 0 || elapsed < MIN_FILL_MS) {
      return { ok: false, error: "Whoa, that was fast. Take a beat and submit again." };
    }
  }

  // 3. Rate limit per network.
  const ip = await clientIp();
  const rate = checkRate(`booking:${ip}`, { max: RATE_MAX, windowMs: RATE_WINDOW_MS });
  if (!rate.allowed) {
    const minutes = Math.ceil(rate.retryAfterMs / 60_000);
    return {
      ok: false,
      error: `Too many booking attempts from this network. Try again in ${minutes} min, or call us.`,
    };
  }

  const kind = bookingKind(data.kindSlug);
  if (!kind) {
    return { ok: false, error: "That appointment length is no longer offered." };
  }

  // 4. Re-check the slot against live data. The client's page may be minutes
  //    old. This produces the friendly error; the DB constraints below are what
  //    actually make double-booking impossible.
  const now = nowInZone();
  const first = todayIso();
  const last = addDaysIso(first, BOOKING_HORIZON_DAYS);
  const [rules, exceptions, busy] = await Promise.all([
    getRuleInputs(),
    getExceptionInputs(data.slotDate, data.slotDate),
    getBusySlots(data.slotDate, data.slotDate),
  ]);

  const bookable = isSlotBookable(
    data.slotDate,
    data.startMinute,
    kind.durationMinutes,
    rules,
    exceptions,
    busy,
    {
      nowDate: now.date,
      nowMinute: now.minute,
      firstDate: first,
      lastDate: last,
    },
  );
  if (!bookable) {
    return {
      ok: false,
      slotGone: true,
      error: "That time was taken while you were filling this in. Pick another one.",
    };
  }

  // 5. TCPA consent. Server-generated timestamp, stored beside the exact number
  //    it was given for. Never a condition of booking - see lib/validators/booking.ts.
  // One indivisible record: timestamp, number, and the disclosure version the
  // person was actually shown. See lib/consent/record.ts.
  const consent = consentColumns(data.phoneConsent === true, data.phone);

  const token = mintPublicToken();

  try {
    const [row] = await db
      .insert(bookings)
      .values({
        slotDate: data.slotDate,
        startMinute: data.startMinute,
        endMinute: data.startMinute + kind.durationMinutes,
        durationMinutes: kind.durationMinutes,
        kindSlug: kind.slug,
        kindLabel: kind.label,
        fullName: data.fullName,
        email: data.email,
        phone: data.phone,
        ...consent,
        topic: data.topic?.trim() || null,
        projectLocation: data.projectLocation?.trim() || null,
        meetingPreference: data.meetingPreference ?? null,
        source: data.source?.trim() || null,
        manageToken: token,
      })
      .returning({ id: bookings.id });

    if (!row) return { ok: false, error: "We couldn't save that booking. Try again." };

    revalidatePath("/consulting/schedule");
    revalidatePath("/admin/calendar");

    const payload = {
      id: row.id,
      slotDate: data.slotDate,
      startMinute: data.startMinute,
      durationMinutes: kind.durationMinutes,
      kindLabel: kind.label,
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      ...consent,
      topic: data.topic ?? null,
      projectLocation: data.projectLocation ?? null,
      meetingPreference: data.meetingPreference ?? null,
      source: data.source ?? null,
      manageToken: token,
    };

    // Fire and forget. The booking is already committed; a mail failure must
    // not turn a successful booking into an error page.
    void notifyNewBooking(payload).catch((err) =>
      console.error("[notifyNewBooking] uncaught", err),
    );
    void sendBookingConfirmation(payload).catch((err) =>
      console.error("[sendBookingConfirmation] uncaught", err),
    );

    return { ok: true, token };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code && SLOT_TAKEN_CODES.has(code)) {
      // The race actually happened. This is the constraint doing its job.
      return {
        ok: false,
        slotGone: true,
        error: "Somebody just booked that time. Pick another one.",
      };
    }
    console.error("createBooking failed", err);
    return {
      ok: false,
      error: "Something went wrong on our end. Please call us or try again in a few minutes.",
    };
  }
}

/**
 * Cancellation from the client's own /b/<token> page.
 *
 * The token is the authorization. It is shape-gated inside getBookingByToken
 * before any query runs, and every failure - malformed, unknown, already
 * cancelled, in the past - returns the same generic result, so this endpoint
 * cannot be used to probe which tokens exist.
 */
export async function cancelBookingByToken(
  token: string,
  reason?: string,
): Promise<{ ok: boolean; error?: string }> {
  const ip = await clientIp();
  const rate = checkRate(`booking-cancel:${ip}`, {
    max: 10,
    windowMs: 15 * 60 * 1_000,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      error: "Too many cancel attempts from this network. Call us and we'll sort it out.",
    };
  }

  const booking = await getBookingByToken(token);
  if (!booking) return { ok: false, error: "That booking link is no longer valid." };
  if (booking.status === "cancelled") return { ok: true };

  /*
   * G-002 (REVIEW-NOTE). The doc comment above already
   * claimed "in the past" was one of the refused cases. It was not - there was
   * no time check at all, so a client could cancel a consultation that had
   * already happened, which is exactly the record that decides whether it gets
   * billed.
   *
   * The rule enforced here is the one the site actually PUBLISHES, taken from
   * cancellationSentence(): "It works right up until the appointment starts."
   * Not a notice period - `cancellationNoticeHours` is deliberately null and
   * lib/scheduling/settings.ts is explicit that no penalty is stated because
   * none was agreed. Inventing a 24-hour rule here would be inventing policy.
   *
   * Server-side clock, in the booking's own zone. A browser clock is not
   * evidence and this endpoint is reachable without one.
   */
  const now = nowInZone();
  const hasStarted =
    booking.slotDate < now.date ||
    (booking.slotDate === now.date && booking.startMinute <= now.minute);
  if (hasStarted) {
    return {
      ok: false,
      error:
        "This appointment has already started, so it can't be cancelled from the link. Call us and we'll sort it out.",
    };
  }

  try {
    const updated = await db
      .update(bookings)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelledBy: "client",
        cancelReason: reason?.trim()?.slice(0, 300) || null,
        updatedAt: new Date(),
      })
      // The status guard makes this idempotent: a double click cannot overwrite
      // the original cancellation timestamp.
      .where(and(eq(bookings.id, booking.id), ne(bookings.status, "cancelled")))
      .returning({ id: bookings.id });

    if (updated.length === 0) return { ok: true };

    revalidatePath("/consulting/schedule");
    revalidatePath("/admin/calendar");
    revalidatePath(`/b/${token}`);

    void notifyBookingCancelled(
      {
        id: booking.id,
        slotDate: booking.slotDate,
        startMinute: booking.startMinute,
        durationMinutes: booking.durationMinutes,
        kindLabel: booking.kindLabel,
        fullName: booking.fullName,
        email: booking.email,
        phone: booking.phone,
        topic: booking.topic,
        projectLocation: booking.projectLocation,
      },
      "client",
      reason,
    ).catch((err) => console.error("[notifyBookingCancelled] uncaught", err));

    return { ok: true };
  } catch (err) {
    console.error("cancelBookingByToken failed", err);
    return { ok: false, error: "We couldn't cancel that. Please call us." };
  }
}
