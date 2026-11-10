/**
 * iCalendar (RFC 5545) generation for a booking. Pure string building, no
 * library, no Date arithmetic of its own - the instant comes from
 * lib/scheduling/time.ts, which is the only file allowed to know about DST.
 *
 * THE THREE THINGS EVERY HAND-ROLLED .ics GETS WRONG, AND WHAT IS DONE HERE
 *
 *  1. LINE ENDINGS. RFC 5545 says CRLF. Not LF. Outlook and several Android
 *     clients silently refuse a file with bare LF, and the failure looks like
 *     "the attachment does nothing", which is impossible to debug from a
 *     support email. Every line here is joined with \r\n.
 *
 *  2. ESCAPING. Backslash, semicolon, comma and newline are all structural
 *     inside a property value. An unescaped comma in "Anytown" truncates
 *     the location; an unescaped newline in a topic corrupts the rest of the
 *     file. escapeText() handles all four, in the right order (backslash first,
 *     or you double-escape the escapes).
 *
 *  3. FOLDING. Lines longer than 75 octets must be folded. A long topic
 *     otherwise produces a file some parsers reject outright.
 *
 * DTSTART/DTEND are emitted in UTC (the trailing Z), which sidesteps having to
 * ship a VTIMEZONE block and is unambiguous everywhere.
 */

import type { IsoDate } from "@/lib/invoicing/dates";
import { toIcsUtc, type MinuteOfDay } from "./time";

export type IcsEvent = {
  /** Stable across updates for this booking. The booking id is ideal. */
  uid: string;
  date: IsoDate;
  startMinute: MinuteOfDay;
  durationMinutes: number;
  summary: string;
  description?: string;
  location?: string;
  organizerName?: string;
  organizerEmail?: string;
  /** Bumped on every re-send so a client's calendar accepts the update. */
  sequence?: number;
  /** `cancelled` emits STATUS:CANCELLED, which removes it from the calendar. */
  cancelled?: boolean;
  /** Injected in tests. Real callers let it default to now. */
  stamp?: Date;
};

/**
 * Backslash FIRST. Reordering these double-escapes the escape character.
 *
 * EMAIL-003 (REVIEW-NOTE): the newline branch used to be
 * `/\r?\n/`, which does not match a LONE carriage return - so a `\r` in a
 * booking topic passed through raw into the attachment, and this function's own
 * comment above claimed it handled newlines. A bare CR is a line terminator to
 * enough parsers to matter. All three forms fold to the literal `\n` escape.
 */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * RFC 5545 line folding: max 75 octets, continuations begin with a single
 * space. Counts UTF-8 BYTES, not characters - a smart quote is 3 octets and a
 * character-counted fold produces a line the spec calls too long.
 */
export function foldLine(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;

  const out: string[] = [];
  let cursor = 0;
  let limit = 75;
  while (cursor < bytes.length) {
    let end = Math.min(cursor + limit, bytes.length);
    // Never split a multi-byte character: back off to a lead byte boundary.
    while (end > cursor && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) {
      end--;
    }
    out.push(bytes.subarray(cursor, end).toString("utf8"));
    cursor = end;
    limit = 74; // continuation lines carry a leading space
  }
  return out.join("\r\n ");
}

function stampUtc(d: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    `${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

/**
 * Returns the .ics body, or null when the wall clock time does not exist - the
 * same refusal localToUtcMs makes. A calendar file for an appointment at a time
 * the clock skipped is not worth guessing at.
 */
export function buildIcs(event: IcsEvent): string | null {
  const dtStart = toIcsUtc(event.date, event.startMinute);
  const endMinute = event.startMinute + event.durationMinutes;
  // An appointment may legitimately end at or past midnight; roll the date.
  const endDate = endMinute >= 1440 ? nextDay(event.date) : event.date;
  const dtEnd = toIcsUtc(endDate, endMinute % 1440);
  if (dtStart === null || dtEnd === null) return null;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Acme Advisory//Booking//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${event.cancelled ? "CANCEL" : "REQUEST"}`,
    "BEGIN:VEVENT",
    `UID:${escapeText(event.uid)}`,
    `DTSTAMP:${stampUtc(event.stamp ?? new Date())}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SEQUENCE:${event.sequence ?? 0}`,
    `STATUS:${event.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    `SUMMARY:${escapeText(event.summary)}`,
  ];

  if (event.description) {
    lines.push(`DESCRIPTION:${escapeText(event.description)}`);
  }
  if (event.location) {
    lines.push(`LOCATION:${escapeText(event.location)}`);
  }
  if (event.organizerEmail) {
    const cn = event.organizerName ? `;CN=${escapeText(event.organizerName)}` : "";
    lines.push(`ORGANIZER${cn}:mailto:${event.organizerEmail}`);
  }

  lines.push("END:VEVENT", "END:VCALENDAR");

  // CRLF. See point 1 at the top of this file.
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Local helper so this module does not import the invoicing date arithmetic. */
function nextDay(iso: IsoDate): IsoDate {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return (
    `${String(next.getUTCFullYear()).padStart(4, "0")}-` +
    `${String(next.getUTCMonth() + 1).padStart(2, "0")}-` +
    `${String(next.getUTCDate()).padStart(2, "0")}`
  );
}
