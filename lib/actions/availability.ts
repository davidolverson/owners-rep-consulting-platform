"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  availabilityExceptions,
  availabilityRules,
  bookings,
} from "@/lib/db/schema/scheduling";
import { notifyBookingCancelled } from "@/lib/notify-booking";
import { getBookingById } from "@/lib/queries/scheduling";
import {
  availabilityExceptionSchema,
  availabilityRuleSchema,
  bookingStatuses,
  type AvailabilityExceptionInput,
  type AvailabilityRuleInput,
} from "@/lib/validators/booking";

/**
 * Admin writes for the calendar. Every export begins with requireSession() -
 * a server action is a public POST endpoint, and the only thing standing
 * between one and the open internet is the check on its first line.
 */

export type ActionResult =
  | { ok: true; id?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

function revalidate() {
  revalidatePath("/admin/calendar");
  revalidatePath("/admin");
  // The public picker reads the same rules, so a change has to reach it too.
  revalidatePath("/consulting/schedule");
}

function fieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path[0]?.toString() ?? "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

const uuid = z.string().uuid();

// ---- Availability rules ----------------------------------------------------

export async function createAvailabilityRule(
  input: AvailabilityRuleInput,
): Promise<ActionResult> {
  await requireSession();
  const parsed = availabilityRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrors(parsed.error),
    };
  }
  try {
    const [row] = await db
      .insert(availabilityRules)
      .values({
        weekday: parsed.data.weekday,
        startMinute: parsed.data.startMinute,
        endMinute: parsed.data.endMinute,
        active: parsed.data.active ?? true,
        label: parsed.data.label?.trim() || null,
      })
      .returning({ id: availabilityRules.id });
    revalidate();
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("createAvailabilityRule failed", err);
    return { ok: false, error: "Couldn't save that window. Try again." };
  }
}

export async function updateAvailabilityRule(
  id: string,
  input: AvailabilityRuleInput,
): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };
  const parsed = availabilityRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrors(parsed.error),
    };
  }
  try {
    await db
      .update(availabilityRules)
      .set({
        weekday: parsed.data.weekday,
        startMinute: parsed.data.startMinute,
        endMinute: parsed.data.endMinute,
        active: parsed.data.active ?? true,
        label: parsed.data.label?.trim() || null,
        updatedAt: new Date(),
      })
      .where(eq(availabilityRules.id, id));
    revalidate();
    return { ok: true, id };
  } catch (err) {
    console.error("updateAvailabilityRule failed", err);
    return { ok: false, error: "Couldn't update that window. Try again." };
  }
}

/**
 * Turning a window off does NOT touch bookings already inside it.
 *
 * That is deliberate and it is the safer of the two behaviours: an appointment
 * a client holds an email and a calendar entry for must never disappear because
 * Alex edited next month's hours. The admin day view keeps showing those
 * bookings, and cancelling one is a separate, explicit act that notifies.
 */
export async function setAvailabilityRuleActive(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };
  try {
    await db
      .update(availabilityRules)
      .set({ active, updatedAt: new Date() })
      .where(eq(availabilityRules.id, id));
    revalidate();
    return { ok: true, id };
  } catch (err) {
    console.error("setAvailabilityRuleActive failed", err);
    return { ok: false, error: "Couldn't change that window. Try again." };
  }
}

export async function deleteAvailabilityRule(id: string): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };
  try {
    await db.delete(availabilityRules).where(eq(availabilityRules.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    console.error("deleteAvailabilityRule failed", err);
    return { ok: false, error: "Couldn't remove that window. Try again." };
  }
}

// ---- One-off exceptions ----------------------------------------------------

export async function createAvailabilityException(
  input: AvailabilityExceptionInput,
): Promise<ActionResult> {
  await requireSession();
  const parsed = availabilityExceptionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrors(parsed.error),
    };
  }
  try {
    const [row] = await db
      .insert(availabilityExceptions)
      .values({
        exceptionDate: parsed.data.exceptionDate,
        opens: parsed.data.opens,
        startMinute: parsed.data.startMinute ?? null,
        endMinute: parsed.data.endMinute ?? null,
        reason: parsed.data.reason?.trim() || null,
      })
      .returning({ id: availabilityExceptions.id });
    revalidate();
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("createAvailabilityException failed", err);
    return { ok: false, error: "Couldn't save that date. Try again." };
  }
}

export async function deleteAvailabilityException(
  id: string,
): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };
  try {
    await db.delete(availabilityExceptions).where(eq(availabilityExceptions.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    console.error("deleteAvailabilityException failed", err);
    return { ok: false, error: "Couldn't remove that date. Try again." };
  }
}

// ---- Bookings, from the office side ---------------------------------------

const statusSchema = z.enum(bookingStatuses);

/**
 * Move a booking between non-cancelled states (completed, no_show, back to
 * confirmed). Cancelling goes through cancelBookingFromOffice instead, because
 * cancelling has to write the cancellation columns and send mail - and the
 * bookings_cancel_fields CHECK constraint rejects a bare status flip anyway.
 */
export async function setBookingStatus(
  id: string,
  status: string,
): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };
  const parsed = statusSchema.safeParse(status);
  if (!parsed.success) return { ok: false, error: "Unknown status." };
  if (parsed.data === "cancelled") {
    return { ok: false, error: "Use Cancel so the client is notified." };
  }
  try {
    await db
      .update(bookings)
      .set({ status: parsed.data, updatedAt: new Date() })
      .where(eq(bookings.id, id));
    revalidate();
    return { ok: true, id };
  } catch (err) {
    console.error("setBookingStatus failed", err);
    return { ok: false, error: "Couldn't update that booking. Try again." };
  }
}

export async function cancelBookingFromOffice(
  id: string,
  reason?: string,
): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };

  const booking = await getBookingById(id);
  if (!booking) return { ok: false, error: "That booking no longer exists." };
  if (booking.status === "cancelled") return { ok: true, id };

  try {
    const updated = await db
      .update(bookings)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelledBy: "office",
        cancelReason: reason?.trim()?.slice(0, 300) || null,
        updatedAt: new Date(),
      })
      .where(and(eq(bookings.id, id), ne(bookings.status, "cancelled")))
      .returning({ id: bookings.id });

    revalidate();
    if (updated.length === 0) return { ok: true, id };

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
      "office",
      reason,
    ).catch((err) => console.error("[notifyBookingCancelled] uncaught", err));

    return { ok: true, id };
  } catch (err) {
    console.error("cancelBookingFromOffice failed", err);
    return { ok: false, error: "Couldn't cancel that booking. Try again." };
  }
}

export async function setBookingNotes(
  id: string,
  notes: string,
): Promise<ActionResult> {
  await requireSession();
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid id." };
  const trimmed = notes.trim().slice(0, 4000);
  try {
    await db
      .update(bookings)
      .set({ adminNotes: trimmed || null, updatedAt: new Date() })
      .where(eq(bookings.id, id));
    revalidate();
    return { ok: true, id };
  } catch (err) {
    console.error("setBookingNotes failed", err);
    return { ok: false, error: "Couldn't save that note. Try again." };
  }
}
