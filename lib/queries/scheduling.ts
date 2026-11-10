import "server-only";

import { and, asc, desc, eq, gte, lte, ne, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  availabilityExceptions,
  availabilityRules,
  bookings,
  type AvailabilityException,
  type AvailabilityRule,
  type Booking,
} from "@/lib/db/schema/scheduling";
import { isWellFormedToken } from "@/lib/invoicing/token";
import type { BusyInput, ExceptionInput, RuleInput } from "@/lib/scheduling/slots";

/**
 * Reads for the booking calendar.
 *
 * EVERY PUBLIC READ IS CATCH-SAFE AND RETURNS EMPTY.
 * Same reasoning as lib/queries/media.ts and lib/queries/testimonials.ts: the
 * Docker build stage prerenders pages with no DATABASE_URL, and a throw there
 * fails the build.
 *
 * ⛔ "EMPTY MEANS NO AVAILABILITY" WAS WRONG, AND THAT IS DEGRADE-001
 * (REVIEW-NOTE). Swallowing to `[]` collapses TWO different
 * facts into one value: "nobody has configured hours yet" and "the database is
 * unreachable". The page then stated the first one - "Online scheduling is not
 * switched on yet" - during an outage. That is a false claim about the business,
 * published to the public, and it hid the outage on top.
 *
 * Measured, not argued: with the container stopped and with the container up
 * but the tables empty, /consulting/schedule rendered BYTE-IDENTICAL output.
 *
 * So the swallowing readers stay (the build needs them) and
 * `readAvailability()` is added beside them as the gateway that can tell the
 * two apart, mirroring `readPublishedRate()` in lib/queries/settings.ts. Any
 * PUBLIC page that makes a statement about whether booking is open must read
 * through the gateway. The bare readers are for callers that genuinely only
 * need a list.
 *
 * NOTE the other consequence, which bit this project once already: a page that
 * reads these MUST be `force-dynamic` or it bakes an empty calendar at build
 * time and serves it until the next rebuild. /consulting/schedule sets it.
 */

/** `cancelled` rows free their slot; everything else still occupies it. */
const LIVE = ne(bookings.status, "cancelled");

/**
 * The raw read. THROWS on a database failure - that is the point of it, and it
 * is what lets `readAvailability()` tell an outage from an empty table. The
 * swallowing wrapper below is the one every existing caller keeps using.
 */
async function selectAvailabilityRules(): Promise<AvailabilityRule[]> {
  return await db
    .select()
    .from(availabilityRules)
    .orderBy(asc(availabilityRules.weekday), asc(availabilityRules.startMinute));
}

export async function getAvailabilityRules(): Promise<AvailabilityRule[]> {
  try {
    return await selectAvailabilityRules();
  } catch (err) {
    console.error("[getAvailabilityRules] failed", err);
    return [];
  }
}

/** Only the fields the pure slot generator needs, already narrowed to active. */
export async function getRuleInputs(): Promise<RuleInput[]> {
  const rows = await getAvailabilityRules();
  return rows.map((r) => ({
    weekday: r.weekday,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
    active: r.active,
  }));
}

/** Raw read. Throws. See selectAvailabilityRules. */
async function selectAvailabilityExceptions(
  fromDate: string,
  toDate: string,
): Promise<AvailabilityException[]> {
  return await db
    .select()
    .from(availabilityExceptions)
    .where(
      and(
        gte(availabilityExceptions.exceptionDate, fromDate),
        lte(availabilityExceptions.exceptionDate, toDate),
      ),
    )
    .orderBy(asc(availabilityExceptions.exceptionDate));
}

export async function getAvailabilityExceptions(
  fromDate: string,
  toDate: string,
): Promise<AvailabilityException[]> {
  try {
    return await selectAvailabilityExceptions(fromDate, toDate);
  } catch (err) {
    console.error("[getAvailabilityExceptions] failed", err);
    return [];
  }
}

export async function getExceptionInputs(
  fromDate: string,
  toDate: string,
): Promise<ExceptionInput[]> {
  const rows = await getAvailabilityExceptions(fromDate, toDate);
  return rows.map((e) => ({
    exceptionDate: e.exceptionDate,
    opens: e.opens,
    startMinute: e.startMinute,
    endMinute: e.endMinute,
  }));
}

/**
 * The occupied minutes in a date range. Returns ONLY times - no names, no email
 * addresses. The public slot grid needs to know a slot is taken; it has no
 * business knowing by whom, and a query that never selects the PII cannot leak
 * it into a client component by accident.
 */
/** Raw read. Throws. See selectAvailabilityRules. */
async function selectBusySlots(
  fromDate: string,
  toDate: string,
): Promise<BusyInput[]> {
  return await db
    .select({
      slotDate: bookings.slotDate,
      startMinute: bookings.startMinute,
      endMinute: bookings.endMinute,
    })
    .from(bookings)
    .where(
      and(LIVE, gte(bookings.slotDate, fromDate), lte(bookings.slotDate, toDate)),
    );
}

export async function getBusySlots(
  fromDate: string,
  toDate: string,
): Promise<BusyInput[]> {
  try {
    return await selectBusySlots(fromDate, toDate);
  } catch (err) {
    console.error("[getBusySlots] failed", err);
    return [];
  }
}

/**
 * Three states, never two. Fixes DEGRADE-001.
 *
 *   live            we read the tables and there IS bookable availability
 *   none-configured we read the tables and there is genuinely nothing set up
 *   unavailable     we could not read the tables at all
 *
 * `isConfirmed` is false only for `unavailable`. A page must not make ANY
 * statement about whether booking is open when it is false - the whole defect
 * was a page asserting "not switched on yet" from a failed read.
 *
 * Deliberately mirrors `readPublishedRate()`: one call, one place that decides
 * what a failure means, and a source the caller has to look at.
 */
export type AvailabilitySource = "live" | "none-configured" | "unavailable";

export type AvailabilityReading = {
  rules: RuleInput[];
  exceptions: ExceptionInput[];
  busy: BusyInput[];
  source: AvailabilitySource;
  /** False means "we do not know", which is not the same as "nothing is open". */
  isConfirmed: boolean;
};

export async function readAvailability(
  fromDate: string,
  toDate: string,
): Promise<AvailabilityReading> {
  try {
    // One round trip each, in parallel, exactly as the page did before.
    const [rules, exceptions, busy] = await Promise.all([
      selectAvailabilityRules(),
      selectAvailabilityExceptions(fromDate, toDate),
      selectBusySlots(fromDate, toDate),
    ]);

    const ruleInputs: RuleInput[] = rules.map((r) => ({
      weekday: r.weekday,
      startMinute: r.startMinute,
      endMinute: r.endMinute,
      active: r.active,
    }));
    const exceptionInputs: ExceptionInput[] = exceptions.map((e) => ({
      exceptionDate: e.exceptionDate,
      opens: e.opens,
      startMinute: e.startMinute,
      endMinute: e.endMinute,
    }));

    const hasAny =
      ruleInputs.some((r) => r.active) || exceptionInputs.some((e) => e.opens);

    return {
      rules: ruleInputs,
      exceptions: exceptionInputs,
      busy,
      source: hasAny ? "live" : "none-configured",
      isConfirmed: true,
    };
  } catch (err) {
    console.error("[readAvailability] read failed", err);
    return {
      rules: [],
      exceptions: [],
      busy: [],
      source: "unavailable",
      isConfirmed: false,
    };
  }
}

/** Full rows for the admin calendar. Admin-only: this one carries the PII. */
export async function getBookingsInRange(
  fromDate: string,
  toDate: string,
): Promise<Booking[]> {
  try {
    return await db
      .select()
      .from(bookings)
      .where(and(gte(bookings.slotDate, fromDate), lte(bookings.slotDate, toDate)))
      .orderBy(asc(bookings.slotDate), asc(bookings.startMinute));
  } catch (err) {
    console.error("[getBookingsInRange] failed", err);
    return [];
  }
}

export async function getUpcomingBookings(
  fromDate: string,
  limit = 10,
): Promise<Booking[]> {
  try {
    return await db
      .select()
      .from(bookings)
      .where(and(LIVE, gte(bookings.slotDate, fromDate)))
      .orderBy(asc(bookings.slotDate), asc(bookings.startMinute))
      .limit(limit);
  } catch (err) {
    console.error("[getUpcomingBookings] failed", err);
    return [];
  }
}

export async function getBookingById(id: string): Promise<Booking | null> {
  try {
    const [row] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getBookingById] failed", err);
    return null;
  }
}

/**
 * The client's own /b/<token> lookup.
 *
 * Shape-gated BEFORE the query, exactly like the invoice token path: a
 * malformed or oversized path segment must never become database load, and
 * every failure mode - malformed, unknown, revoked - returns the same null so
 * the caller can 404 all of them identically. A distinguishable response would
 * confirm to a prober that a particular token once existed, which leaks that a
 * client relationship exists.
 *
 * EXPLICIT COLUMN PROJECTION — never `select()` the whole row. Consent columns,
 * admin notes, lead/client FKs and the manage token itself are not needed to
 * render or cancel the appointment, and must not ride along in the RSC payload.
 */
export type PublicBookingView = {
  id: string;
  slotDate: string;
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  kindLabel: string;
  fullName: string;
  email: string;
  phone: string;
  topic: string | null;
  projectLocation: string | null;
  meetingPreference: string | null;
  status: Booking["status"];
};

export async function getBookingByToken(
  token: unknown,
): Promise<PublicBookingView | null> {
  if (!isWellFormedToken(token)) return null;
  try {
    const [row] = await db
      .select({
        id: bookings.id,
        slotDate: bookings.slotDate,
        startMinute: bookings.startMinute,
        endMinute: bookings.endMinute,
        durationMinutes: bookings.durationMinutes,
        kindLabel: bookings.kindLabel,
        fullName: bookings.fullName,
        email: bookings.email,
        phone: bookings.phone,
        topic: bookings.topic,
        projectLocation: bookings.projectLocation,
        meetingPreference: bookings.meetingPreference,
        status: bookings.status,
      })
      .from(bookings)
      .where(eq(bookings.manageToken, token))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getBookingByToken] failed", err);
    return null;
  }
}

/** Dashboard counters. One round trip, not four. */
export async function getBookingCounts(todayIso: string): Promise<{
  upcoming: number;
  today: number;
}> {
  try {
    const [row] = await db
      .select({
        upcoming: sql<number>`count(*) filter (where ${bookings.status} = 'confirmed' and ${bookings.slotDate} >= ${todayIso})`,
        today: sql<number>`count(*) filter (where ${bookings.status} <> 'cancelled' and ${bookings.slotDate} = ${todayIso})`,
      })
      .from(bookings);
    return {
      upcoming: Number(row?.upcoming ?? 0),
      today: Number(row?.today ?? 0),
    };
  } catch (err) {
    console.error("[getBookingCounts] failed", err);
    return { upcoming: 0, today: 0 };
  }
}

/** Recent history for a client record, newest first. */
export async function getBookingsForClient(clientId: string): Promise<Booking[]> {
  try {
    return await db
      .select()
      .from(bookings)
      .where(eq(bookings.clientId, clientId))
      .orderBy(desc(bookings.slotDate), desc(bookings.startMinute));
  } catch (err) {
    console.error("[getBookingsForClient] failed", err);
    return [];
  }
}
