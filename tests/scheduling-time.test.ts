import { describe, expect, it } from "vitest";

import {
  addMonthsIso,
  daysInMonth,
  formatClock,
  formatDayLong,
  formatHhMm,
  formatMonthYear,
  formatRange,
  localToUtcMs,
  nowInZone,
  parseHhMm,
  startOfMonthIso,
  toIcsUtc,
  toOffsetIso,
  utcMsToLocal,
  weekdayOfIso,
  zoneOffsetMinutes,
} from "@/lib/scheduling/time";

/**
 * The DST cases are the reason this file exists. Every other assertion here is
 * cheap insurance; the spring-forward and fall-back blocks are the ones that
 * catch a real regression, because the naive implementation of localToUtcMs
 * passes everything else.
 *
 * 2026 US transitions: forward Sun Mar 8 (2:00 -> 3:00), back Sun Nov 1
 * (2:00 -> 1:00).
 */

describe("minute-of-day parsing and formatting", () => {
  it("parses HH:MM", () => {
    expect(parseHhMm("00:00")).toBe(0);
    expect(parseHhMm("09:30")).toBe(570);
    expect(parseHhMm("14:00")).toBe(840);
    expect(parseHhMm("23:59")).toBe(1439);
  });

  it("rejects anything that is not a real 24h wall time", () => {
    for (const bad of ["24:00", "9:30", "09:60", "0930", "", "-1:00"]) {
      expect(() => parseHhMm(bad)).toThrow();
    }
  });

  it("round-trips through formatHhMm", () => {
    for (const m of [0, 1, 570, 720, 840, 1439]) {
      expect(parseHhMm(formatHhMm(m))).toBe(m);
    }
  });

  it("formats a 12-hour clock without a locale", () => {
    expect(formatClock(0)).toBe("12:00 AM");
    expect(formatClock(60)).toBe("1:00 AM");
    expect(formatClock(570)).toBe("9:30 AM");
    expect(formatClock(720)).toBe("12:00 PM");
    expect(formatClock(840)).toBe("2:00 PM");
    expect(formatClock(1439)).toBe("11:59 PM");
  });

  it("formats a range, wrapping an end of midnight", () => {
    expect(formatRange(570, 60)).toBe("9:30 AM to 10:30 AM");
    expect(formatRange(1380, 60)).toBe("11:00 PM to 12:00 AM");
  });
});

describe("calendar arithmetic", () => {
  it("reads weekday without letting a zone shift it", () => {
    expect(weekdayOfIso("2026-08-04")).toBe(2); // Tuesday
    expect(weekdayOfIso("2026-08-09")).toBe(0); // Sunday
    expect(weekdayOfIso("2026-01-01")).toBe(4); // Thursday
  });

  it("finds month starts and lengths, including leap February", () => {
    expect(startOfMonthIso("2026-08-04")).toBe("2026-08-01");
    expect(daysInMonth("2026-02-10")).toBe(28);
    expect(daysInMonth("2028-02-10")).toBe(29);
    expect(daysInMonth("2026-08-01")).toBe(31);
    expect(daysInMonth("2026-04-01")).toBe(30);
  });

  it("adds months without the Jan-31 overflow bug", () => {
    // Naive month arithmetic turns Jan 31 + 1 month into March 3.
    expect(addMonthsIso("2026-01-31", 1)).toBe("2026-02-01");
    expect(addMonthsIso("2026-12-15", 1)).toBe("2027-01-01");
    expect(addMonthsIso("2026-01-15", -1)).toBe("2025-12-01");
    expect(addMonthsIso("2026-08-04", 0)).toBe("2026-08-01");
  });

  it("formats headings", () => {
    expect(formatMonthYear("2026-08-04")).toBe("August 2026");
    expect(formatDayLong("2026-08-04")).toBe("Tuesday, August 4");
  });
});

describe("zone offset", () => {
  it("is EST in January and EDT in July", () => {
    expect(zoneOffsetMinutes(Date.UTC(2026, 0, 15, 17, 0))).toBe(-300);
    expect(zoneOffsetMinutes(Date.UTC(2026, 6, 15, 17, 0))).toBe(-240);
  });
});

describe("localToUtcMs", () => {
  it("converts a standard-time wall clock", () => {
    // 2026-01-15 09:00 EST = 14:00 UTC
    expect(localToUtcMs("2026-01-15", 540)).toBe(Date.UTC(2026, 0, 15, 14, 0));
  });

  it("converts a daylight-time wall clock", () => {
    // 2026-07-15 09:00 EDT = 13:00 UTC
    expect(localToUtcMs("2026-07-15", 540)).toBe(Date.UTC(2026, 6, 15, 13, 0));
  });

  it("returns null for a wall clock the spring-forward skipped", () => {
    // 2026-03-08: the Eastern clock jumps 01:59:59 -> 03:00:00.
    // 2:00, 2:30 and 2:59 never happen.
    expect(localToUtcMs("2026-03-08", 120)).toBeNull();
    expect(localToUtcMs("2026-03-08", 150)).toBeNull();
    expect(localToUtcMs("2026-03-08", 179)).toBeNull();
  });

  it("still converts the hours either side of the spring-forward gap", () => {
    // 01:30 EST = 06:30 UTC
    expect(localToUtcMs("2026-03-08", 90)).toBe(Date.UTC(2026, 2, 8, 6, 30));
    // 03:30 EDT = 07:30 UTC
    expect(localToUtcMs("2026-03-08", 210)).toBe(Date.UTC(2026, 2, 8, 7, 30));
    // A normal business hour on the transition day is unaffected.
    expect(localToUtcMs("2026-03-08", 600)).toBe(Date.UTC(2026, 2, 8, 14, 0));
  });

  it("resolves a fall-back ambiguous wall clock to the first occurrence", () => {
    // 2026-11-01: 01:00-01:59 happens twice, first EDT (UTC-4) then EST (UTC-5).
    // 01:30 EDT = 05:30 UTC is the earlier of the two. Documented choice.
    expect(localToUtcMs("2026-11-01", 90)).toBe(Date.UTC(2026, 10, 1, 5, 30));
  });

  it("handles midnight and the last minute of a day", () => {
    expect(localToUtcMs("2026-08-04", 0)).toBe(Date.UTC(2026, 7, 4, 4, 0));
    expect(localToUtcMs("2026-08-04", 1439)).toBe(Date.UTC(2026, 7, 5, 3, 59));
  });
});

describe("utcMsToLocal", () => {
  it("inverts localToUtcMs across both offsets", () => {
    for (const [date, minute] of [
      ["2026-01-15", 540],
      ["2026-07-15", 540],
      ["2026-08-04", 840],
      ["2026-11-01", 720],
      ["2026-03-08", 600],
    ] as const) {
      const utc = localToUtcMs(date, minute);
      expect(utc).not.toBeNull();
      expect(utcMsToLocal(utc!)).toEqual({ date, minute });
    }
  });

  it("reports the Anytown date, not the UTC one, late in the evening", () => {
    // 2026-08-05 01:00 UTC is still 2026-08-04 21:00 in Anytown.
    expect(utcMsToLocal(Date.UTC(2026, 7, 5, 1, 0))).toEqual({
      date: "2026-08-04",
      minute: 1260,
    });
  });
});

describe("nowInZone", () => {
  it("reads the injected instant, not the wall clock of the test runner", () => {
    expect(nowInZone(new Date(Date.UTC(2026, 7, 4, 23, 15)))).toEqual({
      date: "2026-08-04",
      minute: 19 * 60 + 15,
    });
  });
});

describe("serialization for calendars", () => {
  it("emits an offset datetime with the right offset for the season", () => {
    expect(toOffsetIso("2026-08-04", 840)).toBe("2026-08-04T14:00:00-04:00");
    expect(toOffsetIso("2026-01-15", 540)).toBe("2026-01-15T09:00:00-05:00");
  });

  it("emits ics UTC basic format", () => {
    expect(toIcsUtc("2026-08-04", 840)).toBe("20260804T180000Z");
    expect(toIcsUtc("2026-01-15", 540)).toBe("20260115T140000Z");
  });

  it("refuses to print a time that does not exist", () => {
    expect(toOffsetIso("2026-03-08", 150)).toBeNull();
    expect(toIcsUtc("2026-03-08", 150)).toBeNull();
  });
});
