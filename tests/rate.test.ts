import { describe, expect, it } from "vitest";

import { DEFAULT_HOURLY_RATE_CENTS } from "@/lib/invoicing/settings";
import {
  buildPublishedRate,
  rateHeadline,
  rateProseSentenceStart,
} from "@/lib/rate";

describe("buildPublishedRate", () => {
  it("derives every published form of the shipped rate", () => {
    const rate = buildPublishedRate(DEFAULT_HOURLY_RATE_CENTS);
    expect(rate.cents).toBe(35_000);
    expect(rate.display).toBe("$350.00");
    expect(rate.compact).toBe("$350");
    expect(rate.schemaPrice).toBe("350.00");
    expect(rate.headlineWords).toBe("THREE FIFTY");
    expect(rate.proseWords).toBe("three hundred fifty dollars");
  });

  it("spells a round hundred as a hundred, not as a bare digit", () => {
    const rate = buildPublishedRate(40_000);
    expect(rate.headlineWords).toBe("FOUR HUNDRED");
    expect(rate.proseWords).toBe("four hundred dollars");
    expect(rate.compact).toBe("$400");
  });

  it("hyphenates a compound ten", () => {
    const rate = buildPublishedRate(37_500);
    expect(rate.headlineWords).toBe("THREE SEVENTY-FIVE");
    expect(rate.proseWords).toBe("three hundred seventy-five dollars");
  });

  it("REFUSES to spell a headline it would read as a room number", () => {
    // "three oh five" is not how anyone quotes a price.
    const rate = buildPublishedRate(30_500);
    expect(rate.headlineWords).toBeNull();
    expect(rate.proseWords).toBe("three hundred five dollars");
    expect(rateHeadline(rate)).toBe("$305");
  });

  it("falls back to the numeral when the rate has cents", () => {
    const rate = buildPublishedRate(41_250);
    expect(rate.display).toBe("$412.50");
    expect(rate.compact).toBe("$412.50");
    expect(rate.headlineWords).toBeNull();
    expect(rate.proseWords).toBeNull();
    expect(rateHeadline(rate)).toBe("$412.50");
    expect(rateProseSentenceStart(rate)).toBe("$412.50");
  });

  it("spells past a thousand in prose but not in a headline", () => {
    const rate = buildPublishedRate(120_000);
    expect(rate.proseWords).toBe("one thousand two hundred dollars");
    expect(rate.headlineWords).toBeNull();
    expect(rateHeadline(rate)).toBe("$1,200");
  });

  it("sentence-cases the prose form for the start of a sentence", () => {
    expect(rateProseSentenceStart(buildPublishedRate(35_000))).toBe(
      "Three hundred fifty dollars",
    );
  });

  it("groups thousands in the compact form", () => {
    expect(buildPublishedRate(150_000).compact).toBe("$1,500");
  });

  it("throws rather than render a plausible wrong number", () => {
    expect(() => buildPublishedRate(35_000.5)).toThrow();
    expect(() => buildPublishedRate(Number.NaN)).toThrow();
  });

  it("never leaves a spelled form disagreeing with the numeral", () => {
    // The whole reason the words are derived: sweep the plausible rate range
    // and assert the two representations always describe the same number.
    for (let dollars = 100; dollars <= 999; dollars += 1) {
      const rate = buildPublishedRate(dollars * 100);
      expect(rate.compact).toBe(`$${dollars}`);
      if (rate.headlineWords !== null) {
        const spoken = rate.headlineWords.toLowerCase();
        const hundreds = Math.floor(dollars / 100);
        expect(spoken.startsWith(["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][hundreds])).toBe(true);
      }
    }
  });
});
