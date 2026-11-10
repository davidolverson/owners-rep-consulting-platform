/**
 * Date-only helpers. Pure, zero imports, no date library.
 *
 * HARD RULE, READ THIS BEFORE TOUCHING AN INVOICE DATE:
 *
 *   NEVER call `new Date(isoString)` on an invoice date, and never render one
 *   with `toLocaleDateString`.
 *
 * `new Date("2026-08-04")` parses as UTC midnight. Rendered anywhere west of
 * Greenwich - which includes Anytown - that instant is 8pm on 2026-08-03, so
 * every invoice would be date-stamped a day early. The failure is invisible in
 * a UTC container and appears the moment a human in Eastern time looks at it.
 *
 * Invoice dates are CALENDAR FACTS. They are `date` columns in Postgres, they
 * arrive as "YYYY-MM-DD" strings, they are compared as strings, they are
 * formatted by string surgery, and no Date object is ever constructed from one.
 *
 * Arithmetic goes through Date.UTC, where a day is exactly 86,400,000 ms with no
 * DST, so +N days is exact across spring-forward, fall-back, leap days and year
 * rolls alike.
 *
 * todayIso() is the ONLY timezone-aware function in the invoicing code, and it
 * is aware of exactly one zone: America/New_York. That is what stops a UTC
 * container issuing an invoice dated tomorrow every evening after 8pm.
 */

export const INVOICE_TIME_ZONE = "America/New_York";

/** A calendar date as "YYYY-MM-DD". */
export type IsoDate = string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type IsoParts = { year: number; month: number; day: number };

/**
 * Validates shape AND real-calendar existence: "2026-02-30" and "2026-13-01"
 * both throw, because the round-trip through Date.UTC does not come back the
 * same. Postgres would reject them too; better to fail in the validator.
 */
export function parseIsoParts(iso: string): IsoParts {
  if (!ISO_DATE.test(iso)) {
    throw new Error(`Expected a YYYY-MM-DD date, got: ${iso}`);
  }
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const roundTrip = new Date(Date.UTC(year, month - 1, day));
  if (
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() !== month - 1 ||
    roundTrip.getUTCDate() !== day
  ) {
    throw new Error(`Not a real calendar date: ${iso}`);
  }
  return { year, month, day };
}

/** Non-throwing shape+calendar check, for validators and type guards. */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string") return false;
  try {
    parseIsoParts(value);
    return true;
  } catch {
    return false;
  }
}

function formatUtc(ms: number): IsoDate {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function utcMs(iso: string): number {
  const { year, month, day } = parseIsoParts(iso);
  return Date.UTC(year, month - 1, day);
}

/** addDaysIso("2026-07-26", 30) === "2026-08-25". Exact across every boundary. */
export function addDaysIso(iso: string, days: number): IsoDate {
  if (!Number.isInteger(days)) {
    throw new Error(`Day offset must be an integer, got: ${days}`);
  }
  return formatUtc(utcMs(iso) + days * 86_400_000);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function diffDaysIso(from: string, to: string): number {
  return (utcMs(to) - utcMs(from)) / 86_400_000;
}

/**
 * Today's calendar date in Anytown, not in UTC and not in the container's
 * accidental locale. `en-CA` is the locale whose numeric date format is already
 * "YYYY-MM-DD", so there is nothing to reassemble.
 */
export function todayIso(now: Date = new Date()): IsoDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: INVOICE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Chronological comparison. Zero-padded ISO dates sort lexicographically in
 * calendar order, which is the whole reason this format was chosen.
 */
export function compareIso(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** "2026-08-25" -> "08/25/2026". String surgery: no Date, so no drift. */
export function formatIsoUs(iso: string): string {
  parseIsoParts(iso);
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
}

/** "2026-08-25" -> "August 25, 2026". Still no Date object. */
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function formatIsoLong(iso: string): string {
  const { year, month, day } = parseIsoParts(iso);
  return `${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

/** Net-N terms. dueDateFor("2026-07-26", 30) === "2026-08-25". */
export function dueDateFor(issueIso: string, netDays: number): IsoDate {
  if (!Number.isInteger(netDays) || netDays < 0) {
    throw new Error(`Net terms must be a non-negative integer, got: ${netDays}`);
  }
  return addDaysIso(issueIso, netDays);
}
