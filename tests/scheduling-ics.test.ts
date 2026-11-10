import { describe, expect, it } from "vitest";

import { buildIcs, escapeText, foldLine } from "@/lib/scheduling/ics";

const STAMP = new Date(Date.UTC(2026, 7, 4, 12, 0, 0));

function base() {
  return {
    uid: "booking-abc@builder.example.com",
    date: "2026-08-04",
    startMinute: 840, // 2:00 PM EDT
    durationMinutes: 60,
    summary: "Consultation - Acme Construction",
    stamp: STAMP,
  };
}

describe("escapeText", () => {
  it("escapes the four structural characters", () => {
    expect(escapeText("Anytown, ST")).toBe("Anytown\\, ST");
    expect(escapeText("a;b")).toBe("a\\;b");
    expect(escapeText("line1\nline2")).toBe("line1\\nline2");
    expect(escapeText("line1\r\nline2")).toBe("line1\\nline2");
  });

  it("escapes the backslash FIRST so escapes are not double-escaped", () => {
    // Wrong order gives "a\\\\;b" here. Backslash first gives "a\\\\\\;b".
    expect(escapeText("a\\;b")).toBe("a\\\\\\;b");
    expect(escapeText("C:\\jobs")).toBe("C:\\\\jobs");
  });
});

describe("foldLine", () => {
  it("leaves a short line alone", () => {
    expect(foldLine("SUMMARY:short")).toBe("SUMMARY:short");
  });

  it("folds past 75 octets with a leading space on continuations", () => {
    const long = `DESCRIPTION:${"x".repeat(200)}`;
    const folded = foldLine(long);
    expect(folded).toContain("\r\n ");
    for (const line of folded.split("\r\n")) {
      expect(Buffer.from(line, "utf8").length).toBeLessThanOrEqual(75);
    }
    // Unfolding must reproduce the original exactly.
    expect(folded.split("\r\n ").join("")).toBe(long);
  });

  it("never splits a multi-byte character", () => {
    // Each em-dash is 3 octets; a character-counted fold would cut one in half.
    const long = `DESCRIPTION:${"\u2014".repeat(60)}`;
    const folded = foldLine(long);
    expect(folded.split("\r\n ").join("")).toBe(long);
    expect(folded).not.toContain("\uFFFD");
  });
});

describe("buildIcs", () => {
  it("emits CRLF line endings, not bare LF", () => {
    const ics = buildIcs(base())!;
    expect(ics).toContain("\r\n");
    // Every LF must be preceded by a CR. Outlook rejects bare LF outright.
    expect(/[^\r]\n/.test(ics)).toBe(false);
  });

  it("wraps the event in a valid envelope", () => {
    const ics = buildIcs(base())!;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("VERSION:2.0");
  });

  it("converts the local wall clock to a UTC instant", () => {
    // 2:00 PM EDT on 2026-08-04 is 18:00 UTC; a 1-hour meeting ends at 19:00.
    const ics = buildIcs(base())!;
    expect(ics).toContain("DTSTART:20260804T180000Z");
    expect(ics).toContain("DTEND:20260804T190000Z");
  });

  it("uses the standard-time offset in winter", () => {
    // 9:00 AM EST on 2026-01-15 is 14:00 UTC.
    const ics = buildIcs({ ...base(), date: "2026-01-15", startMinute: 540 })!;
    expect(ics).toContain("DTSTART:20260115T140000Z");
  });

  it("rolls the date when an appointment runs to midnight", () => {
    // 11:00 PM + 1h. The end is the next calendar day.
    const ics = buildIcs({ ...base(), startMinute: 1380 })!;
    expect(ics).toContain("DTSTART:20260805T030000Z");
    expect(ics).toContain("DTEND:20260805T040000Z");
  });

  it("returns null for a wall clock the spring-forward skipped", () => {
    expect(buildIcs({ ...base(), date: "2026-03-08", startMinute: 150 })).toBeNull();
  });

  it("escapes a comma in the location instead of truncating it", () => {
    const ics = buildIcs({ ...base(), location: "Old Town, Anytown, ST" })!;
    expect(ics).toContain("LOCATION:Old Town\\, Anytown\\, ST");
  });

  it("escapes a newline in the topic instead of corrupting the file", () => {
    const ics = buildIcs({ ...base(), description: "Bid one\nBid two" })!;
    expect(ics).toContain("DESCRIPTION:Bid one\\nBid two");
    // The raw newline must not survive into the body as a real line break.
    expect(ics).not.toContain("DESCRIPTION:Bid one\r\nBid two");
  });

  it("emits a CANCEL method and CANCELLED status when cancelled", () => {
    const ics = buildIcs({ ...base(), cancelled: true, sequence: 1 })!;
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("SEQUENCE:1");
    // Same UID as the original, or the client cannot match it to the invite it
    // already accepted.
    expect(ics).toContain(`UID:${base().uid}`);
  });

  it("defaults to a REQUEST at sequence 0", () => {
    const ics = buildIcs(base())!;
    expect(ics).toContain("METHOD:REQUEST");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("SEQUENCE:0");
  });

  it("includes the organizer when given one", () => {
    const ics = buildIcs({
      ...base(),
      organizerName: "Alex Builder",
      organizerEmail: "alex@example.com",
    })!;
    expect(ics).toContain("ORGANIZER;CN=Alex Builder:mailto:alex@example.com");
  });
});
