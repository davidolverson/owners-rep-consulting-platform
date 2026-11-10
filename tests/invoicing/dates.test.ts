import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addDaysIso,
  compareIso,
  diffDaysIso,
  dueDateFor,
  formatIsoLong,
  formatIsoUs,
  INVOICE_TIME_ZONE,
  isIsoDate,
  parseIsoParts,
  todayIso,
} from "@/lib/invoicing/dates";

afterEach(() => {
  vi.useRealTimers();
});

describe("parseIsoParts / isIsoDate", () => {
  it("accepts real calendar dates", () => {
    expect(parseIsoParts("2026-08-04")).toEqual({ year: 2026, month: 8, day: 4 });
    expect(isIsoDate("2024-02-29")).toBe(true); // leap day
  });

  it("rejects the wrong shape", () => {
    for (const bad of ["2026-8-4", "08/04/2026", "2026-08-04T00:00:00Z", "", "today"]) {
      expect(isIsoDate(bad), bad).toBe(false);
    }
  });

  it("rejects dates that look fine but are not on the calendar", () => {
    // Postgres would reject these too; better to fail in the validator.
    for (const bad of ["2026-02-30", "2026-13-01", "2026-00-10", "2025-02-29"]) {
      expect(isIsoDate(bad), bad).toBe(false);
    }
  });

  it("rejects non-strings without throwing", () => {
    expect(isIsoDate(undefined)).toBe(false);
    expect(isIsoDate(20260804)).toBe(false);
    expect(isIsoDate(new Date())).toBe(false);
  });
});

describe("addDaysIso", () => {
  it("matches the reference invoice's Net 30 pair", () => {
    expect(addDaysIso("2026-07-26", 30)).toBe("2026-08-25");
    expect(dueDateFor("2026-07-26", 30)).toBe("2026-08-25");
  });

  it("crosses a month rollover", () => {
    expect(addDaysIso("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDaysIso("2026-04-30", 1)).toBe("2026-05-01");
  });

  it("crosses a year rollover in both directions", () => {
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysIso("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("crosses a leap day and a non-leap February", () => {
    expect(addDaysIso("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysIso("2024-02-29", 1)).toBe("2024-03-01");
    expect(addDaysIso("2025-02-28", 1)).toBe("2025-03-01");
    expect(addDaysIso("2024-01-01", 366)).toBe("2025-01-01");
  });

  it("crosses BOTH US DST boundaries without losing or gaining a day", () => {
    // Spring forward 2026-03-08, fall back 2026-11-01 in America/New_York.
    // Local-time arithmetic would land on the 23rd or 25th hour here; UTC days
    // are exactly 86,400,000 ms, so this is arithmetic, not luck.
    expect(addDaysIso("2026-03-07", 1)).toBe("2026-03-08");
    expect(addDaysIso("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDaysIso("2026-03-01", 31)).toBe("2026-04-01");
    expect(addDaysIso("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDaysIso("2026-11-01", 1)).toBe("2026-11-02");
    expect(addDaysIso("2026-10-01", 31)).toBe("2026-11-01");
  });

  it("rejects a non-integer offset", () => {
    expect(() => addDaysIso("2026-08-04", 1.5)).toThrow();
  });
});

describe("timezone drift - the tests that would fail under a naive conversion", () => {
  it("+1 day done the naive UTC-midnight way lands on the WRONG calendar day in Anytown", () => {
    // This is the failure the whole module exists to prevent. Date.parse() of a
    // date-only string is UTC midnight; adding a day gives 2026-03-09T00:00Z,
    // which in Eastern time is still the EVENING OF THE 8TH.
    const naive = new Date(Date.parse("2026-03-08") + 86_400_000);
    const naiveInAnytown = new Intl.DateTimeFormat("en-CA", {
      timeZone: INVOICE_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(naive);

    expect(naiveInAnytown).toBe("2026-03-08"); // wrong: a day was eaten
    expect(addDaysIso("2026-03-08", 1)).toBe("2026-03-09"); // right
    expect(addDaysIso("2026-03-08", 1)).not.toBe(naiveInAnytown);
  });

  it("formatIsoUs shows the date that was stored, not the one before it", () => {
    // `new Date("2026-08-04").toLocaleDateString("en-US", { timeZone: ET })`
    // renders 08/03/2026: UTC midnight is 8pm the previous evening in Anytown.
    const naive = new Date("2026-08-04").toLocaleDateString("en-US", {
      timeZone: INVOICE_TIME_ZONE,
    });
    expect(naive).toBe("8/3/2026"); // wrong: invoices dated a day early
    expect(formatIsoUs("2026-08-04")).toBe("08/04/2026"); // right
  });

  it("todayIso is Anytown's date, not the container's UTC date", () => {
    vi.useFakeTimers();
    // 01:30 UTC on the 5th is 21:30 on the 4th in Anytown (EDT, UTC-4). A UTC
    // container would date every evening's invoice TOMORROW.
    vi.setSystemTime(new Date("2026-08-05T01:30:00Z"));
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-08-05");
    expect(todayIso()).toBe("2026-08-04");
  });

  it("todayIso still tracks Anytown in winter, when the offset changes", () => {
    vi.useFakeTimers();
    // 04:30 UTC on Jan 2 is 23:30 on Jan 1 in Anytown (EST, UTC-5).
    vi.setSystemTime(new Date("2026-01-02T04:30:00Z"));
    expect(todayIso()).toBe("2026-01-01");
  });
});

describe("diffDaysIso / compareIso", () => {
  it("counts whole days in both directions", () => {
    expect(diffDaysIso("2026-07-26", "2026-08-25")).toBe(30);
    expect(diffDaysIso("2026-08-25", "2026-07-26")).toBe(-30);
    expect(diffDaysIso("2026-08-04", "2026-08-04")).toBe(0);
    expect(diffDaysIso("2026-03-01", "2026-03-31")).toBe(30); // across DST
  });

  it("compares ISO dates chronologically as plain strings", () => {
    expect(compareIso("2026-01-02", "2026-01-10")).toBe(-1);
    expect(compareIso("2026-01-10", "2026-01-02")).toBe(1);
    expect(compareIso("2026-01-02", "2026-01-02")).toBe(0);
    expect(compareIso("2025-12-31", "2026-01-01")).toBe(-1);
  });
});

describe("display formatting", () => {
  it("formats US short and long forms by string surgery", () => {
    expect(formatIsoUs("2026-08-25")).toBe("08/25/2026");
    expect(formatIsoUs("2026-01-01")).toBe("01/01/2026");
    expect(formatIsoLong("2026-08-25")).toBe("August 25, 2026");
    expect(formatIsoLong("2026-12-01")).toBe("December 1, 2026");
  });

  it("throws rather than rendering garbage for a malformed date", () => {
    expect(() => formatIsoUs("not-a-date")).toThrow();
    expect(() => formatIsoLong("2026-13-01")).toThrow();
  });
});

describe("dueDateFor", () => {
  it("handles Net 0 (due on receipt) and long terms", () => {
    expect(dueDateFor("2026-08-04", 0)).toBe("2026-08-04");
    expect(dueDateFor("2026-08-04", 45)).toBe("2026-09-18");
    expect(dueDateFor("2026-12-15", 60)).toBe("2027-02-13");
  });

  it("rejects negative terms", () => {
    expect(() => dueDateFor("2026-08-04", -1)).toThrow();
  });
});
