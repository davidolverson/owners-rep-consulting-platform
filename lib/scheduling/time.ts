/**
 * Wall-clock helpers for the booking calendar. Pure, no date library.
 *
 * READ lib/invoicing/dates.ts FIRST. Everything it says about calendar dates
 * holds here unchanged: a booking's DAY is a `date` column, it arrives as
 * "YYYY-MM-DD", and no Date object is ever constructed from one.
 *
 * WHAT THIS FILE ADDS, AND WHY IT IS SEPARATE
 * An invoice date is only a date. A booking is a date AND a time of day AND,
 * eventually, an instant that has to land in somebody's email as "2:00 PM".
 * That third thing is where scheduling code normally breaks, so the rules are:
 *
 *  1. A BOOKING IS STORED AS (slot_date, start_minute), BOTH LOCAL TO ANYTOWN.
 *     Not as a timestamp. `start_minute` is minutes from local midnight, so
 *     2:00 PM is 840 on every day of the year including the two DST days. This
 *     is what lets the UNIQUE index on (slot_date, start_minute) be the actual
 *     double-booking guard - a uniqueness constraint over timestamps cannot
 *     express "the same 2 PM" without first solving the problem below.
 *
 *  2. THE INSTANT IS DERIVED, NEVER STORED. localToUtcMs() converts (date,
 *     minute) to a real UTC instant for the .ics file and the confirmation
 *     email. Deriving means the two can never disagree.
 *
 *  3. NON-EXISTENT WALL CLOCK TIMES RETURN null, THEY DO NOT GUESS.
 *     On 2026-03-08 the Eastern clock jumps 01:59:59 -> 03:00:00. 2:30 AM did
 *     not happen. Every naive implementation silently returns 1:30 or 3:30 for
 *     it. localToUtcMs returns null instead, and the slot generator drops any
 *     slot it cannot place, so a nonexistent hour is never offered and never
 *     booked. Business hours make this rare - it costs nothing to be right.
 *
 *  4. AMBIGUOUS TIMES RESOLVE TO THE FIRST OCCURRENCE.
 *     On 2026-11-01 the Eastern clock repeats 01:00-01:59. A 1:30 AM booking
 *     has two valid instants; this returns the earlier (still-EDT) one. That is
 *     a documented, tested choice, not an accident.
 *
 * The only timezone-aware thing in here is Intl. There is no offset table to
 * rot when Congress next moves the DST dates.
 */

import { INVOICE_TIME_ZONE, parseIsoParts, type IsoDate } from "@/lib/invoicing/dates";

/** Same zone as the invoicing side. One clock for the whole business. */
export const SCHEDULING_TIME_ZONE = INVOICE_TIME_ZONE;

export const MINUTES_PER_DAY = 1440;

/** Minutes from local midnight. 0 = 12:00 AM, 840 = 2:00 PM, 1439 = 11:59 PM. */
export type MinuteOfDay = number;

/** 0 = Sunday .. 6 = Saturday, matching Date#getUTCDay and the DB column. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

// ---------------------------------------------------------------------------
// Minute-of-day parsing and formatting
// ---------------------------------------------------------------------------

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "09:30" -> 570. Throws on anything that is not a real 24h wall time. */
export function parseHhMm(value: string): MinuteOfDay {
  const m = HH_MM.exec(value);
  if (!m) throw new Error(`Expected a HH:MM 24-hour time, got: ${value}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function isMinuteOfDay(value: unknown): value is MinuteOfDay {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < MINUTES_PER_DAY
  );
}

/** 570 -> "09:30". The form value; never shown to a client. */
export function formatHhMm(minute: MinuteOfDay): string {
  assertMinute(minute);
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * 570 -> "9:30 AM", 840 -> "2:00 PM", 0 -> "12:00 AM", 720 -> "12:00 PM".
 * String surgery, not toLocaleTimeString: the container's locale is not a thing
 * this site is willing to depend on.
 */
export function formatClock(minute: MinuteOfDay): string {
  assertMinute(minute);
  const h24 = Math.floor(minute / 60);
  const m = minute % 60;
  const suffix = h24 < 12 ? "AM" : "PM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** "9:30 AM to 10:30 AM". End may land on 1440 (midnight) and reads as 12:00 AM. */
export function formatRange(start: MinuteOfDay, durationMinutes: number): string {
  const end = start + durationMinutes;
  return `${formatClock(start)} to ${formatClock(end % MINUTES_PER_DAY)}`;
}

function assertMinute(minute: number): void {
  if (!Number.isInteger(minute) || minute < 0 || minute >= MINUTES_PER_DAY) {
    throw new Error(`Minute of day out of range: ${minute}`);
  }
}

// ---------------------------------------------------------------------------
// Calendar arithmetic on ISO date strings
// ---------------------------------------------------------------------------

/**
 * Day of week for a calendar date. Pure: builds the instant in UTC and reads it
 * back in UTC, so no zone can shift it. "2026-08-04" -> 2 (Tuesday).
 */
export function weekdayOfIso(iso: string): Weekday {
  const { year, month, day } = parseIsoParts(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() as Weekday;
}

/** First of the month containing `iso`. "2026-08-04" -> "2026-08-01". */
export function startOfMonthIso(iso: string): IsoDate {
  parseIsoParts(iso);
  return `${iso.slice(0, 7)}-01`;
}

/** Days in the month containing `iso`. Handles February and leap years. */
export function daysInMonth(iso: string): number {
  const { year, month } = parseIsoParts(iso);
  // Day 0 of the NEXT month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Month start N months away. addMonthsIso("2026-01-31", 1) === "2026-02-01". */
export function addMonthsIso(iso: string, months: number): IsoDate {
  if (!Number.isInteger(months)) {
    throw new Error(`Month offset must be an integer, got: ${months}`);
  }
  const { year, month } = parseIsoParts(iso);
  const zeroBased = (year * 12 + (month - 1)) + months;
  const y = Math.floor(zeroBased / 12);
  const m = zeroBased - y * 12 + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
}

/** "2026-08" for grouping and month-nav query params. */
export function monthKey(iso: string): string {
  parseIsoParts(iso);
  return iso.slice(0, 7);
}

/** "2026-08-04" -> "August 4". No year: the month grid already shows it. */
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export function formatMonthYear(iso: string): string {
  const { year, month } = parseIsoParts(iso);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

/** "2026-08-04" -> "Tuesday, August 4". The line a client reads on a slot. */
export function formatDayLong(iso: string): string {
  const { month, day } = parseIsoParts(iso);
  return `${WEEKDAY_NAMES[weekdayOfIso(iso)]}, ${MONTH_NAMES[month - 1]} ${day}`;
}

// ---------------------------------------------------------------------------
// The zone boundary: local wall clock <-> UTC instant
// ---------------------------------------------------------------------------

/**
 * One formatter, constructed once. Intl.DateTimeFormat construction is the
 * expensive part and a slot grid calls this a few hundred times per render.
 */
const ZONED_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: SCHEDULING_TIME_ZONE,
  hour12: false,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/**
 * Reads the Anytown wall clock at a UTC instant and re-encodes those digits as
 * if they were UTC. The difference between that and the real instant IS the
 * offset - which is how you get a zone offset out of Intl without a table.
 */
function wallClockAsUtcMs(utcMs: number): number {
  const parts = ZONED_PARTS.formatToParts(new Date(utcMs));
  let year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0;
  for (const p of parts) {
    switch (p.type) {
      case "year": year = Number(p.value); break;
      case "month": month = Number(p.value); break;
      case "day": day = Number(p.value); break;
      // Some ICU builds render midnight as hour "24" under hour12:false.
      case "hour": hour = Number(p.value) % 24; break;
      case "minute": minute = Number(p.value); break;
      case "second": second = Number(p.value); break;
    }
  }
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** Offset of America/New_York at an instant, in minutes. EST -300, EDT -240. */
export function zoneOffsetMinutes(utcMs: number): number {
  return (wallClockAsUtcMs(utcMs) - utcMs) / 60_000;
}

/**
 * (calendar date, minute of day) in Anytown -> the UTC instant, or null when
 * that wall clock time does not exist because the clock sprang forward over it.
 *
 * Two passes: guess with the offset in effect at the naive instant, then redo
 * with the offset actually in effect at the guess. That converges everywhere
 * outside the transition hour. The round-trip check at the end is what catches
 * the transition hour instead of silently returning a neighbouring time.
 */
export function localToUtcMs(iso: string, minute: MinuteOfDay): number | null {
  assertMinute(minute);
  const { year, month, day } = parseIsoParts(iso);
  const naive = Date.UTC(year, month - 1, day) + minute * 60_000;

  let guess = naive - zoneOffsetMinutes(naive) * 60_000;
  guess = naive - zoneOffsetMinutes(guess) * 60_000;

  // If the wall clock at `guess` is not the wall clock we asked for, no instant
  // in this zone carries that wall clock. Spring-forward gap.
  if (wallClockAsUtcMs(guess) !== naive) return null;
  return guess;
}

/** The Anytown wall clock at a UTC instant. Inverse of localToUtcMs. */
export function utcMsToLocal(utcMs: number): { date: IsoDate; minute: MinuteOfDay } {
  const asUtc = wallClockAsUtcMs(utcMs);
  const d = new Date(asUtc);
  const date =
    `${String(d.getUTCFullYear()).padStart(4, "0")}-` +
    `${String(d.getUTCMonth() + 1).padStart(2, "0")}-` +
    `${String(d.getUTCDate()).padStart(2, "0")}`;
  return { date, minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** Where the Anytown clock is right now. The "is this slot in the past" input. */
export function nowInZone(now: Date = new Date()): {
  date: IsoDate;
  minute: MinuteOfDay;
} {
  return utcMsToLocal(now.getTime());
}

/**
 * "2026-08-04T14:00:00-04:00" - a real offset datetime for the .ics file and
 * the JSON-LD. Returns null for a wall clock that does not exist, same as
 * localToUtcMs, because there is nothing truthful to print for one.
 */
export function toOffsetIso(iso: string, minute: MinuteOfDay): string | null {
  const utcMs = localToUtcMs(iso, minute);
  if (utcMs === null) return null;
  const offset = zoneOffsetMinutes(utcMs);
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  const oh = String(Math.floor(abs / 60)).padStart(2, "0");
  const om = String(abs % 60).padStart(2, "0");
  return `${iso}T${formatHhMm(minute)}:00${sign}${oh}:${om}`;
}

/** "20260804T180000Z" - the UTC basic format an .ics DTSTART requires. */
export function toIcsUtc(iso: string, minute: MinuteOfDay): string | null {
  const utcMs = localToUtcMs(iso, minute);
  if (utcMs === null) return null;
  const d = new Date(utcMs);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    `${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}
