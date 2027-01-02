import { describe, expect, it } from "vitest";

import {
  applyMarkupBps,
  assertSafeCents,
  divRoundHalfAwayFromZero,
  formatBps,
  formatCents,
  formatCentsBare,
  formatHours,
  MAX_CENTS,
  PG_INTEGER_MAX,
  multiplyHoursByRate,
  parseDollarsToCents,
  parseHoursToHundredths,
  parsePercentToBps,
  sumCents,
} from "@/lib/invoicing/money";

const big = (n: number) => BigInt(n);

describe("divRoundHalfAwayFromZero", () => {
  it("rounds an exact quotient not at all", () => {
    expect(divRoundHalfAwayFromZero(big(400), big(2))).toBe(big(200));
  });

  it("rounds a tie UP for positive values (half-up, what an invoice reader expects)", () => {
    expect(divRoundHalfAwayFromZero(big(7), big(2))).toBe(big(4));
    expect(divRoundHalfAwayFromZero(big(5), big(2))).toBe(big(3));
  });

  it("rounds a tie AWAY FROM ZERO for negative values, so f(-x) === -f(x)", () => {
    // This is the property that keeps a credit line an exact mirror of the
    // charge it reverses instead of drifting a cent. Plain "half up" would
    // return -3n here and break the symmetry.
    expect(divRoundHalfAwayFromZero(big(-7), big(2))).toBe(big(-4));
    expect(divRoundHalfAwayFromZero(big(7), big(2))).toBe(
      -divRoundHalfAwayFromZero(big(-7), big(2)),
    );
  });

  it("rounds below a tie down", () => {
    expect(divRoundHalfAwayFromZero(big(149), big(100))).toBe(big(1));
    expect(divRoundHalfAwayFromZero(big(150), big(100))).toBe(big(2));
    expect(divRoundHalfAwayFromZero(big(151), big(100))).toBe(big(2));
  });

  it("throws on a zero denominator instead of returning Infinity", () => {
    expect(() => divRoundHalfAwayFromZero(big(1), big(0))).toThrow();
  });
});

describe("assertSafeCents", () => {
  it("passes integers through", () => {
    expect(assertSafeCents(0)).toBe(0);
    expect(assertSafeCents(-2500)).toBe(-2500);
    expect(assertSafeCents(big(2409527))).toBe(2409527);
  });

  it("rejects a float, which is the whole point of the money rule", () => {
    expect(() => assertSafeCents(22.5)).toThrow(/integer number of cents/);
  });

  it("rejects NaN and out-of-range values", () => {
    expect(() => assertSafeCents(Number.NaN)).toThrow();
    expect(() => assertSafeCents(MAX_CENTS + 1)).toThrow(/out of range/);
    expect(() => assertSafeCents(-MAX_CENTS - 1)).toThrow(/out of range/);
  });
});

describe("parseDollarsToCents", () => {
  it("parses the shapes a human actually types", () => {
    const cases: Array<[string, number]> = [
      ["22.50", 2250],
      ["22.5", 2250],
      ["22", 2200],
      ["0.25", 25],
      [".25", 25],
      ["$1,234.50", 123450],
      ["1,234,567.89", 123456789],
      [" -$ 1,234.50 ", -123450],
      ["$ +1,234", 123400],
      ["  $200  ", 20000],
      ["-25", -2500],
      ["-$25.00", -2500],
      ["$-25.00", -2500],
      ["0", 0],
    ];
    for (const [raw, expected] of cases) {
      const result = parseDollarsToCents(raw);
      expect(result.ok, `${raw} -> ${JSON.stringify(result)}`).toBe(true);
      if (result.ok) expect(result.value, raw).toBe(expected);
    }
  });

  it("rejects misplaced commas instead of changing the amount", () => {
    for (const raw of ["1,25", "1,23,456", "1,,234", ",25", "25,", "11.2,5"]) {
      expect(parseDollarsToCents(raw).ok, raw).toBe(false);
    }
  });

  it("never joins digits separated by whitespace", () => {
    for (const raw of ["22 50", "1\t25", "$1, 234.50", "10.0 1"]) {
      expect(parseDollarsToCents(raw).ok, raw).toBe(false);
    }
  });

  it("accepts at most one sign and one currency symbol", () => {
    for (const raw of ["--25", "-$-25", "+$-25", "$+-25", "$$25", "$-$25"]) {
      expect(parseDollarsToCents(raw).ok, raw).toBe(false);
    }
  });

  it("REFUSES three decimals rather than silently rounding them", () => {
    // A money field that quietly changes what someone typed is how a wrong
    // number reaches a client.
    const result = parseDollarsToCents("1.555");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("Use at most two decimal places.");
  });

  it("rejects junk, empties and overflow", () => {
    for (const raw of ["", "   ", "abc", "1.2.3", "12-34", "$", "1e5", "(25)"]) {
      expect(parseDollarsToCents(raw).ok, raw).toBe(false);
    }
    expect(parseDollarsToCents("100000000.01").ok).toBe(false);
  });

  it("never produces a float", () => {
    for (const raw of ["0.01", "0.1", "1.10", "999999.99"]) {
      const result = parseDollarsToCents(raw);
      expect(result.ok).toBe(true);
      if (result.ok) expect(Number.isInteger(result.value), raw).toBe(true);
    }
  });
});

describe("parseHoursToHundredths", () => {
  it("accepts decimal and clock forms on the quarter hour", () => {
    const cases: Array<[string, number]> = [
      ["8.25", 825],
      ["11", 1100],
      ["0.25", 25],
      ["0.5", 50],
      ["0.50", 50],
      [".75", 75],
      ["8:15", 825],
      ["8:30", 850],
      ["8:45", 875],
      ["1:00", 100],
      ["4.75h", 475],
      ["24", 2400],
    ];
    for (const [raw, expected] of cases) {
      const result = parseHoursToHundredths(raw);
      expect(result.ok, `${raw} -> ${JSON.stringify(result)}`).toBe(true);
      if (result.ok) expect(result.value, raw).toBe(expected);
    }
  });

  it("rejects anything off the quarter hour, with the message the form shows", () => {
    for (const raw of ["8.3", "0.1", "1.33", "8:10", "8:20"]) {
      const result = parseHoursToHundredths(raw);
      expect(result.ok, raw).toBe(false);
      if (!result.ok) {
        expect(result.error, raw).toBe("Log time in quarter-hour steps (0.25).");
      }
    }
  });

  it("rejects zero, negatives, junk and more than a day", () => {
    for (const raw of ["0", "0.00", "-1", "-0.25", "abc", "", "24.25", "100"]) {
      expect(parseHoursToHundredths(raw).ok, raw).toBe(false);
    }
  });

  it("rejects three decimals before it even reaches the quarter-hour rule", () => {
    const result = parseHoursToHundredths("8.250");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("Use at most two decimal places.");
  });
});

describe("parsePercentToBps", () => {
  it("maps percent-with-two-decimals exactly onto basis points", () => {
    const cases: Array<[string, number]> = [
      ["12", 1200],
      ["12.5", 1250],
      ["12.05", 1205],
      ["0", 0],
      ["100", 10000],
      ["12%", 1200],
    ];
    for (const [raw, expected] of cases) {
      const result = parsePercentToBps(raw);
      expect(result.ok, raw).toBe(true);
      if (result.ok) expect(result.value, raw).toBe(expected);
    }
  });

  it("rejects over 100%, negatives and three decimals", () => {
    expect(parsePercentToBps("101").ok).toBe(false);
    expect(parsePercentToBps("-1").ok).toBe(false);
    expect(parsePercentToBps("12.555").ok).toBe(false);
    expect(parsePercentToBps("").ok).toBe(false);
  });
});

describe("multiplyHoursByRate", () => {
  it("computes Alex's $200.00/hr rate over fractional hours", () => {
    const rate = 20_000;
    const cases: Array<[number, number]> = [
      [25, 5_000],
      [50, 10_000],
      [125, 25_000],
      [175, 35_000],
      [475, 95_000],
      [825, 165_000],
      [1100, 220_000],
    ];
    for (const [hoursHundredths, expected] of cases) {
      expect(multiplyHoursByRate(hoursHundredths, rate), `${hoursHundredths}`).toBe(
        expected,
      );
    }
  });

  it("rounds the fractional cent half-up on a rate that does not divide evenly", () => {
    // $208.33/hr for 0.25h = $52.0825 -> 5208 cents (.25 rounds down)
    expect(multiplyHoursByRate(25, 20_833)).toBe(5_208);
    // 0.75h at $208.33 = $156.2475 -> 15625 (.75 rounds up)
    expect(multiplyHoursByRate(75, 20_833)).toBe(15_625);
    // An exact half: 0.5h at $100.01 = $50.005 -> 5001 (half rounds UP)
    expect(multiplyHoursByRate(50, 10_001)).toBe(5_001);
  });

  it("rejects fractional hours outright", () => {
    expect(() => multiplyHoursByRate(8.25, 20_000)).toThrow(/integer hundredths/);
  });
});

describe("applyMarkupBps", () => {
  it("reproduces the reference invoice's 12% markup exactly", () => {
    // 211631 * 1200 / 10000 = 25395.72 -> 25396 = $253.96
    expect(applyMarkupBps(211_631, 1200)).toBe(25_396);
  });

  it("rounds an exact half-cent UP, and its negative mirror DOWN", () => {
    // Pinned deliberately: a future refactor must not silently flip the
    // direction of the rounding rule on the markup line.
    expect(applyMarkupBps(1, 5000)).toBe(1); // 0.5 -> 1
    expect(applyMarkupBps(-1, 5000)).toBe(-1); // -0.5 -> -1
    expect(applyMarkupBps(3, 5000)).toBe(2); // 1.5 -> 2
  });

  it("is zero for a zero rate and for a zero base", () => {
    expect(applyMarkupBps(211_631, 0)).toBe(0);
    expect(applyMarkupBps(0, 1200)).toBe(0);
  });

  it("on the AGGREGATE beats per-line, which rounds small expenses to nothing", () => {
    // Three 3-cent expenses at 12%.
    const perLine = sumCents([3, 3, 3].map((c) => applyMarkupBps(c, 1200)));
    const aggregate = applyMarkupBps(sumCents([3, 3, 3]), 1200);
    expect(perLine).toBe(0);
    expect(aggregate).toBe(1);
  });

  it("rejects a markup outside 0-100%", () => {
    expect(() => applyMarkupBps(1000, -1)).toThrow();
    expect(() => applyMarkupBps(1000, 10_001)).toThrow();
    expect(() => applyMarkupBps(1000, 12.5)).toThrow();
  });
});

describe("sumCents", () => {
  it("is 0 for an empty array", () => {
    expect(sumCents([])).toBe(0);
  });

  it("is exact over many values and handles negatives", () => {
    expect(sumCents([78_450, 41_200, 29_875, 18_640, 12_500])).toBe(180_665);
    expect(sumCents([1000, -250, -750])).toBe(0);
  });

  it("refuses a float in the fold", () => {
    expect(() => sumCents([100, 0.5])).toThrow();
  });
});

describe("formatting", () => {
  it("formats cents with grouping and a sign", () => {
    expect(formatCents(2_409_527)).toBe("$24,095.27");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(100)).toBe("$1.00");
    expect(formatCents(-2500)).toBe("-$25.00");
    expect(formatCents(1_000_000_00)).toBe("$1,000,000.00");
  });

  it("formats bare cents for CSV, so a spreadsheet reads a number", () => {
    expect(formatCentsBare(2_409_527)).toBe("24095.27");
    expect(formatCentsBare(-2500)).toBe("-25.00");
    expect(formatCentsBare(5)).toBe("0.05");
  });

  it("formats hours with trailing zeros trimmed", () => {
    expect(formatHours(825)).toBe("8.25");
    expect(formatHours(1100)).toBe("11");
    expect(formatHours(50)).toBe("0.5");
    expect(formatHours(25)).toBe("0.25");
    expect(formatHours(0)).toBe("0");
    expect(formatHours(7900)).toBe("79");
  });

  it("formats basis points as a percentage", () => {
    expect(formatBps(1200)).toBe("12%");
    expect(formatBps(1250)).toBe("12.5%");
    expect(formatBps(1205)).toBe("12.05%");
    expect(formatBps(0)).toBe("0%");
    expect(formatBps(10_000)).toBe("100%");
  });

  it("round-trips parse -> format for every two-decimal amount", () => {
    for (const raw of ["0.01", "1.00", "22.50", "1234.56", "99999.99"]) {
      const parsed = parseDollarsToCents(raw);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(formatCentsBare(parsed.value)).toBe(Number(raw).toFixed(2));
      }
    }
  });
});

/**
 * Regression: MAX_CENTS was $100,000,000.00, roughly 4.7x the Postgres
 * `integer` range every `_cents` column uses. parseDollarsToCents("30000000.00")
 * returned ok, the Zod schema accepted it, and Postgres then raised a generic
 * "integer out of range" that the action turned into "Couldn't save that
 * expense. Nothing was written." - no field, no reason, no way to act on it.
 */
describe("the money ceiling is the storage ceiling", () => {
  it("never exceeds what an integer column can hold", () => {
    expect(PG_INTEGER_MAX).toBe(2_147_483_647);
    expect(MAX_CENTS).toBeLessThanOrEqual(PG_INTEGER_MAX);
  });

  it("accepts the largest amount the column can actually store", () => {
    expect(parseDollarsToCents("21474836.47")).toEqual({
      ok: true,
      value: PG_INTEGER_MAX,
    });
    expect(assertSafeCents(PG_INTEGER_MAX)).toBe(PG_INTEGER_MAX);
    expect(assertSafeCents(-PG_INTEGER_MAX)).toBe(-PG_INTEGER_MAX);
  });

  it("REFUSES the first cent past it, in the validator rather than at the INSERT", () => {
    const over = parseDollarsToCents("21474836.48");
    expect(over.ok).toBe(false);
    const huge = parseDollarsToCents("30000000.00");
    expect(huge.ok).toBe(false);
    expect(parseDollarsToCents("-30000000.00").ok).toBe(false);
  });

  it("names the ceiling in the refusal, so the field is actionable", () => {
    const over = parseDollarsToCents("30000000.00");
    if (over.ok) throw new Error("expected a refusal");
    expect(over.error).toContain("$21,474,836.47");
  });
});
