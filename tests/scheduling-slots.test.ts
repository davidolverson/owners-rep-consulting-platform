import { describe, expect, it } from "vitest";

import {
  availabilityFor,
  bookableDates,
  isSlotBookable,
  mergeIntervals,
  slotsFor,
  subtractIntervals,
  type ExceptionInput,
  type RuleInput,
  type SlotPolicy,
} from "@/lib/scheduling/slots";

/**
 * Dates used throughout, all 2026:
 *   Mon Aug 3, Tue Aug 4, Wed Aug 5, Sat Aug 8, Sun Aug 9.
 * Weekday numbers are Sunday-based: Mon = 1, Tue = 2, Sat = 6.
 */

/** Tuesdays, 9:00 AM to 5:00 PM. */
const TUESDAY_9_5: RuleInput = {
  weekday: 2,
  startMinute: 540,
  endMinute: 1020,
  active: true,
};

/** A policy that puts "now" far before the dates under test, so notice never bites. */
const policy = (over: Partial<SlotPolicy> = {}): SlotPolicy => ({
  nowDate: "2026-07-01",
  nowMinute: 0,
  firstDate: "2026-07-01",
  lastDate: "2026-12-31",
  ...over,
});

describe("interval algebra", () => {
  it("merges overlapping and touching intervals", () => {
    expect(mergeIntervals([{ start: 540, end: 720 }, { start: 720, end: 1020 }])).toEqual([
      { start: 540, end: 1020 },
    ]);
    expect(mergeIntervals([{ start: 540, end: 700 }, { start: 600, end: 1020 }])).toEqual([
      { start: 540, end: 1020 },
    ]);
  });

  it("keeps a genuine gap", () => {
    expect(
      mergeIntervals([{ start: 540, end: 720 }, { start: 780, end: 1020 }]),
    ).toEqual([{ start: 540, end: 720 }, { start: 780, end: 1020 }]);
  });

  it("drops empty and inverted intervals", () => {
    expect(mergeIntervals([{ start: 600, end: 600 }, { start: 700, end: 650 }])).toEqual([]);
  });

  it("subtracts a hole from the middle", () => {
    expect(
      subtractIntervals([{ start: 540, end: 1020 }], [{ start: 720, end: 780 }]),
    ).toEqual([{ start: 540, end: 720 }, { start: 780, end: 1020 }]);
  });

  it("subtracts holes at both edges and a full cover", () => {
    expect(
      subtractIntervals([{ start: 540, end: 1020 }], [{ start: 500, end: 600 }]),
    ).toEqual([{ start: 600, end: 1020 }]);
    expect(
      subtractIntervals([{ start: 540, end: 1020 }], [{ start: 900, end: 1100 }]),
    ).toEqual([{ start: 540, end: 900 }]);
    expect(
      subtractIntervals([{ start: 540, end: 1020 }], [{ start: 0, end: 1440 }]),
    ).toEqual([]);
  });

  it("is unaffected by holes that miss entirely", () => {
    expect(
      subtractIntervals([{ start: 540, end: 1020 }], [{ start: 1100, end: 1200 }]),
    ).toEqual([{ start: 540, end: 1020 }]);
  });
});

describe("availabilityFor", () => {
  it("returns the weekly rule on a matching weekday and nothing on others", () => {
    expect(availabilityFor("2026-08-04", [TUESDAY_9_5], [])).toEqual([
      { start: 540, end: 1020 },
    ]);
    // Wednesday has no rule.
    expect(availabilityFor("2026-08-05", [TUESDAY_9_5], [])).toEqual([]);
  });

  it("ignores inactive rules", () => {
    expect(
      availabilityFor("2026-08-04", [{ ...TUESDAY_9_5, active: false }], []),
    ).toEqual([]);
  });

  it("unions split rules on the same weekday", () => {
    const morning: RuleInput = { weekday: 2, startMinute: 540, endMinute: 720, active: true };
    const afternoon: RuleInput = { weekday: 2, startMinute: 780, endMinute: 1020, active: true };
    expect(availabilityFor("2026-08-04", [morning, afternoon], [])).toEqual([
      { start: 540, end: 720 },
      { start: 780, end: 1020 },
    ]);
  });

  it("a whole-day block clears the day", () => {
    const off: ExceptionInput = {
      exceptionDate: "2026-08-04",
      opens: false,
      startMinute: null,
      endMinute: null,
    };
    expect(availabilityFor("2026-08-04", [TUESDAY_9_5], [off])).toEqual([]);
  });

  it("a whole-day block beats an open on the same date", () => {
    const exceptions: ExceptionInput[] = [
      { exceptionDate: "2026-08-04", opens: true, startMinute: 600, endMinute: 660 },
      { exceptionDate: "2026-08-04", opens: false, startMinute: null, endMinute: null },
    ];
    expect(availabilityFor("2026-08-04", [TUESDAY_9_5], exceptions)).toEqual([]);
  });

  it("a partial block cuts a hole in the weekly rule", () => {
    const lunchGone: ExceptionInput = {
      exceptionDate: "2026-08-04",
      opens: false,
      startMinute: 720,
      endMinute: 780,
    };
    expect(availabilityFor("2026-08-04", [TUESDAY_9_5], [lunchGone])).toEqual([
      { start: 540, end: 720 },
      { start: 780, end: 1020 },
    ]);
  });

  it("an open adds a Saturday the weekly rules do not cover", () => {
    const saturday: ExceptionInput = {
      exceptionDate: "2026-08-08",
      opens: true,
      startMinute: 540,
      endMinute: 720,
    };
    expect(availabilityFor("2026-08-08", [TUESDAY_9_5], [saturday])).toEqual([
      { start: 540, end: 720 },
    ]);
  });

  it("applies blocks AFTER opens, so a hole punched in an open stays punched", () => {
    // "Around Saturday morning, except 10 to 11."
    const exceptions: ExceptionInput[] = [
      { exceptionDate: "2026-08-08", opens: true, startMinute: 540, endMinute: 720 },
      { exceptionDate: "2026-08-08", opens: false, startMinute: 600, endMinute: 660 },
    ];
    expect(availabilityFor("2026-08-08", [], exceptions)).toEqual([
      { start: 540, end: 600 },
      { start: 660, end: 720 },
    ]);
  });

  it("ignores exceptions belonging to a different date", () => {
    const otherDay: ExceptionInput = {
      exceptionDate: "2026-08-11",
      opens: false,
      startMinute: null,
      endMinute: null,
    };
    expect(availabilityFor("2026-08-04", [TUESDAY_9_5], [otherDay])).toEqual([
      { start: 540, end: 1020 },
    ]);
  });
});

describe("slotsFor", () => {
  it("walks a 9-to-5 Tuesday on the 30-minute grid", () => {
    const slots = slotsFor("2026-08-04", 60, [TUESDAY_9_5], [], [], policy());
    expect(slots).toHaveLength(15); // 9:00 .. 4:00 inclusive, every 30 min
    expect(slots[0]).toEqual({ date: "2026-08-04", startMinute: 540, endMinute: 600 });
    // The last 1-hour start is 4:00 PM, ending exactly at 5:00.
    expect(slots.at(-1)).toEqual({ date: "2026-08-04", startMinute: 960, endMinute: 1020 });
  });

  it("never offers an appointment that would run past the window", () => {
    const twoHour = slotsFor("2026-08-04", 120, [TUESDAY_9_5], [], [], policy());
    expect(twoHour.at(-1)!.startMinute).toBe(900); // 3:00 PM + 2h = 5:00 PM
    expect(twoHour.every((s) => s.endMinute <= 1020)).toBe(true);
  });

  it("returns nothing on a weekday with no rule", () => {
    expect(slotsFor("2026-08-05", 60, [TUESDAY_9_5], [], [], policy())).toEqual([]);
  });

  it("starts the walk on a grid multiple when the rule does not", () => {
    // 9:10 AM to 11:40 AM.
    const odd: RuleInput = { weekday: 2, startMinute: 550, endMinute: 700, active: true };
    const slots = slotsFor("2026-08-04", 60, [odd], [], [], policy());
    // First offered start is 9:30, not 9:10. Last is 10:30, which ends at 11:30
    // and still fits; 11:00 would run to 12:00 and overshoot the 11:40 end.
    expect(slots.map((s) => s.startMinute)).toEqual([570, 600, 630]);
  });

  it("removes slots that overlap a live booking, not just the identical start", () => {
    // A 2-hour booking at 10:00 must kill 9:30, 10:00, 10:30 and 11:00 for a
    // 1-hour appointment.
    const busy = [{ slotDate: "2026-08-04", startMinute: 600, endMinute: 720 }];
    const starts = slotsFor("2026-08-04", 60, [TUESDAY_9_5], [], busy, policy()).map(
      (s) => s.startMinute,
    );
    expect(starts).not.toContain(570);
    expect(starts).not.toContain(600);
    expect(starts).not.toContain(660);
    expect(starts).toContain(540); // 9:00-10:00 still fits
    expect(starts).toContain(720); // 12:00 is clear
  });

  it("ignores bookings on other dates", () => {
    const busy = [{ slotDate: "2026-08-11", startMinute: 600, endMinute: 660 }];
    const starts = slotsFor("2026-08-04", 60, [TUESDAY_9_5], [], busy, policy()).map(
      (s) => s.startMinute,
    );
    expect(starts).toContain(600);
  });

  it("enforces minimum notice on today only", () => {
    // Now is 10:00 AM on the day in question, notice 4h -> nothing before 2:00 PM.
    const today = policy({ nowDate: "2026-08-04", nowMinute: 600 });
    const starts = slotsFor("2026-08-04", 60, [TUESDAY_9_5], [], [], today).map(
      (s) => s.startMinute,
    );
    expect(starts[0]).toBe(840); // 2:00 PM
    expect(starts).not.toContain(780);

    // The following Tuesday is untouched by today's notice window.
    const next = slotsFor("2026-08-11", 60, [TUESDAY_9_5], [], [], today).map(
      (s) => s.startMinute,
    );
    expect(next[0]).toBe(540);
  });

  it("offers nothing today when the notice window spills past midnight", () => {
    const lateEvening = policy({ nowDate: "2026-08-04", nowMinute: 1400 });
    expect(slotsFor("2026-08-04", 60, [TUESDAY_9_5], [], [], lateEvening)).toEqual([]);
  });

  it("refuses dates outside the published window", () => {
    const narrow = policy({ firstDate: "2026-08-05", lastDate: "2026-08-20" });
    expect(slotsFor("2026-08-04", 60, [TUESDAY_9_5], [], [], narrow)).toEqual([]);
    expect(slotsFor("2026-08-25", 60, [TUESDAY_9_5], [], [], narrow)).toEqual([]);
  });

  it("never offers a wall clock time the spring-forward skipped", () => {
    // Sun Mar 8 2026, an all-night window across the 2 AM gap.
    const allNight: RuleInput = { weekday: 0, startMinute: 0, endMinute: 360, active: true };
    const starts = slotsFor(
      "2026-03-08",
      30,
      [allNight],
      [],
      [],
      policy({ nowDate: "2026-01-01", firstDate: "2026-01-01" }),
    ).map((s) => s.startMinute);

    expect(starts).toContain(60); // 1:00 AM exists
    expect(starts).toContain(90); // 1:30 AM exists
    expect(starts).not.toContain(120); // 2:00 AM does not
    expect(starts).not.toContain(150); // 2:30 AM does not
    expect(starts).toContain(180); // 3:00 AM exists
  });

  it("rejects a nonsense duration instead of looping forever", () => {
    expect(slotsFor("2026-08-04", 0, [TUESDAY_9_5], [], [], policy())).toEqual([]);
    expect(slotsFor("2026-08-04", -30, [TUESDAY_9_5], [], [], policy())).toEqual([]);
  });
});

describe("bookableDates", () => {
  it("marks only the dates that actually yield a slot", () => {
    const dates = ["2026-08-03", "2026-08-04", "2026-08-05", "2026-08-11"];
    const open = bookableDates(dates, 60, [TUESDAY_9_5], [], [], policy());
    expect([...open].sort()).toEqual(["2026-08-04", "2026-08-11"]);
  });

  it("does not mark a day whose only window is shorter than the appointment", () => {
    const short: RuleInput = { weekday: 2, startMinute: 540, endMinute: 570, active: true };
    expect(bookableDates(["2026-08-04"], 60, [short], [], [], policy()).size).toBe(0);
  });

  it("does not mark a fully booked day", () => {
    const busy = [{ slotDate: "2026-08-04", startMinute: 540, endMinute: 1020 }];
    expect(bookableDates(["2026-08-04"], 60, [TUESDAY_9_5], [], busy, policy()).size).toBe(0);
  });
});

describe("isSlotBookable", () => {
  it("agrees with slotsFor", () => {
    expect(isSlotBookable("2026-08-04", 540, 60, [TUESDAY_9_5], [], [], policy())).toBe(true);
    // 8:30 AM is before the window.
    expect(isSlotBookable("2026-08-04", 510, 60, [TUESDAY_9_5], [], [], policy())).toBe(false);
    // Not on the grid.
    expect(isSlotBookable("2026-08-04", 555, 60, [TUESDAY_9_5], [], [], policy())).toBe(false);
  });

  it("goes false the moment the slot is taken", () => {
    const busy = [{ slotDate: "2026-08-04", startMinute: 540, endMinute: 600 }];
    expect(isSlotBookable("2026-08-04", 540, 60, [TUESDAY_9_5], [], busy, policy())).toBe(false);
  });
});
