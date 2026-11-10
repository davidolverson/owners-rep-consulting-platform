/**
 * The slot generator. Pure functions over plain data: no database, no clock of
 * its own, no Next.js. Everything it needs is an argument, which is what makes
 * the DST and double-booking behaviour testable instead of hopeful.
 *
 * THE PIPELINE, IN ORDER, AND THE ORDER MATTERS
 *
 *   weekly rules for this weekday
 *     + one-off OPEN exceptions for this date      -> merged into intervals
 *     - one-off BLOCK exceptions for this date     -> blocks win over opens
 *     = the minutes Alex is available
 *
 *   walk those intervals on the 30-minute grid, and drop a candidate start if
 *     - the appointment would run past the end of its interval
 *     - it overlaps a live booking
 *     - it starts sooner than the minimum notice
 *     - that wall clock time does not exist (spring forward)
 *
 * WHY BLOCKS ARE SUBTRACTED LAST
 * "I'm around Saturday morning, except 10 to 11" is the sentence a human says.
 * Applying opens first and blocks second is that sentence. The reverse order
 * would silently re-open the 10 to 11 hole, which is the kind of bug that only
 * shows up as a stranger ringing the doorbell.
 */

import type { IsoDate } from "@/lib/invoicing/dates";
import { compareIso } from "@/lib/invoicing/dates";
import {
  MIN_NOTICE_MINUTES,
  SLOT_INTERVAL_MINUTES,
} from "./settings";
import {
  localToUtcMs,
  weekdayOfIso,
  type MinuteOfDay,
  type Weekday,
} from "./time";

/** Half-open [start, end) in minutes from local midnight. */
export type Interval = { start: number; end: number };

export type RuleInput = {
  weekday: number;
  startMinute: number;
  endMinute: number;
  active: boolean;
};

export type ExceptionInput = {
  exceptionDate: string;
  opens: boolean;
  startMinute: number | null;
  endMinute: number | null;
};

export type BusyInput = {
  slotDate: string;
  startMinute: number;
  endMinute: number;
};

export type SlotPolicy = {
  /** Local date "now" falls on, and minutes into that day. From nowInZone(). */
  nowDate: IsoDate;
  nowMinute: MinuteOfDay;
  /** Inclusive first bookable date and inclusive last, both local. */
  firstDate: IsoDate;
  lastDate: IsoDate;
  minNoticeMinutes?: number;
  intervalMinutes?: number;
};

// ---------------------------------------------------------------------------
// Interval algebra
// ---------------------------------------------------------------------------

/** Sort, drop empties, and fuse touching or overlapping intervals. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const clean = intervals
    .filter((i) => i.end > i.start)
    .map((i) => ({ start: i.start, end: i.end }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const out: Interval[] = [];
  for (const next of clean) {
    const last = out[out.length - 1];
    // `>=` not `>`: [9,12) and [12,17) are one 9-to-5 day with a lunch nobody
    // asked for if they stay separate, and a 2-hour slot at 11 would be refused.
    if (last && next.start <= last.end) {
      if (next.end > last.end) last.end = next.end;
    } else {
      out.push(next);
    }
  }
  return out;
}

/** Remove `holes` from `base`. Both are merged first; result stays merged. */
export function subtractIntervals(
  base: readonly Interval[],
  holes: readonly Interval[],
): Interval[] {
  const merged = mergeIntervals(base);
  const cuts = mergeIntervals(holes);
  if (cuts.length === 0) return merged;

  const out: Interval[] = [];
  for (const span of merged) {
    let cursor = span.start;
    for (const cut of cuts) {
      if (cut.end <= cursor) continue;
      if (cut.start >= span.end) break;
      if (cut.start > cursor) out.push({ start: cursor, end: cut.start });
      cursor = Math.max(cursor, cut.end);
      if (cursor >= span.end) break;
    }
    if (cursor < span.end) out.push({ start: cursor, end: span.end });
  }
  return out.filter((i) => i.end > i.start);
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

// ---------------------------------------------------------------------------
// Availability for one date
// ---------------------------------------------------------------------------

/**
 * The minutes Alex is available on a date, before bookings and notice are
 * considered. Exported because the admin day view wants the raw window even
 * when every slot in it is taken.
 */
export function availabilityFor(
  date: IsoDate,
  rules: readonly RuleInput[],
  exceptions: readonly ExceptionInput[],
): Interval[] {
  const weekday: Weekday = weekdayOfIso(date);
  const forDate = exceptions.filter((e) => e.exceptionDate === date);

  // A whole-day block short-circuits everything, including opens on that date.
  // Marking a day off means the day is off.
  const wholeDayOff = forDate.some(
    (e) => !e.opens && e.startMinute === null && e.endMinute === null,
  );
  if (wholeDayOff) return [];

  const base: Interval[] = rules
    .filter((r) => r.active && r.weekday === weekday)
    .map((r) => ({ start: r.startMinute, end: r.endMinute }));

  const opens: Interval[] = forDate
    .filter((e) => e.opens && e.startMinute !== null && e.endMinute !== null)
    .map((e) => ({ start: e.startMinute!, end: e.endMinute! }));

  const blocks: Interval[] = forDate
    .filter((e) => !e.opens && e.startMinute !== null && e.endMinute !== null)
    .map((e) => ({ start: e.startMinute!, end: e.endMinute! }));

  return subtractIntervals([...base, ...opens], blocks);
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

export type Slot = {
  date: IsoDate;
  startMinute: MinuteOfDay;
  endMinute: number;
};

/**
 * Bookable starts on one date for one duration.
 *
 * `busy` may contain rows for other dates; they are filtered here so callers can
 * hand over a whole month's bookings without slicing per day.
 */
export function slotsFor(
  date: IsoDate,
  durationMinutes: number,
  rules: readonly RuleInput[],
  exceptions: readonly ExceptionInput[],
  busy: readonly BusyInput[],
  policy: SlotPolicy,
): Slot[] {
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) return [];

  // Outside the published window, nothing is bookable regardless of rules.
  if (compareIso(date, policy.firstDate) < 0) return [];
  if (compareIso(date, policy.lastDate) > 0) return [];

  const step = policy.intervalMinutes ?? SLOT_INTERVAL_MINUTES;
  const notice = policy.minNoticeMinutes ?? MIN_NOTICE_MINUTES;

  const taken = busy
    .filter((b) => b.slotDate === date)
    .map((b) => ({ start: b.startMinute, end: b.endMinute }));

  // The earliest minute-of-day that clears the notice requirement. Only bites on
  // today: on any later date every minute is far enough out, and on an earlier
  // date we already returned above.
  //
  // Computed WITHOUT wrapping into the next day on purpose - if now + notice
  // spills past midnight, today has no bookable minute and `Infinity` says so.
  let earliest = 0;
  if (date === policy.nowDate) {
    const threshold = policy.nowMinute + notice;
    earliest = threshold >= 1440 ? Number.POSITIVE_INFINITY : threshold;
  }

  const out: Slot[] = [];
  for (const span of availabilityFor(date, rules, exceptions)) {
    // Start the walk on a grid multiple so a rule beginning at 9:10 still yields
    // 9:30, not 9:10 and 9:40.
    const first = Math.ceil(span.start / step) * step;
    for (let start = first; start + durationMinutes <= span.end; start += step) {
      if (start < earliest) continue;
      const end = start + durationMinutes;
      if (taken.some((t) => start < t.end && t.start < end)) continue;
      // A wall clock that does not exist cannot be an appointment. Rare (the
      // gap is 2-3 AM) and free to check.
      if (localToUtcMs(date, start) === null) continue;
      out.push({ date, startMinute: start, endMinute: end });
    }
  }
  return out.sort((a, b) => a.startMinute - b.startMinute);
}

/**
 * Which dates in a list have at least one bookable slot. Drives the dots on the
 * month grid, and it is the same code path as the day view, so a date can never
 * show a dot and then offer nothing.
 */
export function bookableDates(
  dates: readonly IsoDate[],
  durationMinutes: number,
  rules: readonly RuleInput[],
  exceptions: readonly ExceptionInput[],
  busy: readonly BusyInput[],
  policy: SlotPolicy,
): Set<IsoDate> {
  const open = new Set<IsoDate>();
  for (const date of dates) {
    if (slotsFor(date, durationMinutes, rules, exceptions, busy, policy).length > 0) {
      open.add(date);
    }
  }
  return open;
}

/**
 * Is this exact (date, start, duration) still bookable? The server action calls
 * this immediately before inserting, so a slot that went stale between page load
 * and submit is refused with a real message instead of a constraint violation.
 *
 * This is NOT the double-booking guard - the EXCLUDE constraint in migration
 * 0009 is, because any check-then-insert has a window between the two. This
 * turns the common case into a friendly error and lets the constraint handle the
 * genuinely concurrent one.
 */
export function isSlotBookable(
  date: IsoDate,
  startMinute: number,
  durationMinutes: number,
  rules: readonly RuleInput[],
  exceptions: readonly ExceptionInput[],
  busy: readonly BusyInput[],
  policy: SlotPolicy,
): boolean {
  return slotsFor(date, durationMinutes, rules, exceptions, busy, policy).some(
    (s) => s.startMinute === startMinute,
  );
}
