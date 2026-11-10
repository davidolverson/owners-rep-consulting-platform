import { describe, expect, it } from "vitest";

import {
  isConsultingLead,
  isNetworkLead,
  leadBusinessLine,
  NETWORK_LEAD_SENTINELS,
} from "@/lib/leads-display";
import { budgetRanges, serviceTypes } from "@/lib/validators/lead";

/**
 * THREE BUSINESS LINES, READ FROM ONE NULLABLE COLUMN.
 *
 * `leads.lead_kind` was added on 2026-08-04. Every row written before that has
 * NULL in it, and the remodel form never set one, so NULL is not "unknown" -
 * it is the back catalogue. Any classifier that reads NULL as anything other
 * than remodel hides every lead the business took before the column existed,
 * on six display surfaces and two exports at once.
 *
 * The second rule is that membership is an EXACT MATCH, never a negation.
 * While there were two lines, "not consulting" and "is remodel" were the same
 * sentence. With three they are not, and the surfaces that kept asking the
 * boolean question silently filed every network enquiry as a remodel job,
 * complete with a budget band and a construction subject line. So each
 * predicate is tested against every OTHER member, not just against its own.
 */

describe("leadBusinessLine", () => {
  it("reads NULL as remodel, because NULL is the back catalogue", () => {
    /**
     * ⛔ THE CASE THAT MATTERS MOST, AND THE ONE AN ENUM-SHAPED TEST OMITS.
     * Every pre-2026-08-04 row lands here. A classifier that returned
     * "unknown", threw, or fell through to a fourth branch would make the
     * entire lead history unreadable, and nothing else in the suite would say
     * so.
     */
    expect(leadBusinessLine(null)).toBe("remodel");
  });

  it("reads undefined as remodel too", () => {
    // A row read through a projection that omits the column, or a caller that
    // has not selected it, arrives as undefined rather than null. Same answer.
    expect(leadBusinessLine(undefined)).toBe("remodel");
  });

  const known: [string, string][] = [
    ["remodel", "remodel"],
    ["consulting", "consulting"],
    ["network", "network"],
  ];

  it.each(known)("classifies %s as %s", (kind, line) => {
    expect(leadBusinessLine(kind)).toBe(line);
  });

  it("falls back to remodel for a value it does not know", () => {
    // The documented fall-through. It is the safe answer for a legacy or
    // hand-edited row, and it is asserted here so a future fourth line that
    // silently lands in this branch is visible as a wrong LABEL rather than as
    // a crash nobody can reproduce.
    expect(leadBusinessLine("partnership")).toBe("remodel");
    expect(leadBusinessLine("")).toBe("remodel");
  });

  it("distinguishes all three lines from one another", () => {
    // VERIFY THE VERIFIER. If this function returned "remodel" for everything,
    // the NULL and undefined assertions above would still pass. Three distinct
    // answers is what makes them mean something.
    const lines = new Set(known.map(([kind]) => leadBusinessLine(kind)));
    expect(lines.size, "the classifier collapses the business lines").toBe(3);
  });
});

describe("isNetworkLead is an exact match, never a negation", () => {
  it("is true for a network row", () => {
    // The positive case first: every rejection below is meaningless if the
    // predicate is false unconditionally.
    expect(isNetworkLead("network")).toBe(true);
  });

  const notNetwork = [null, undefined, "remodel", "consulting", "", "networking", "Network", "NETWORK", "network "];

  it.each(notNetwork.map((v) => [String(v), v] as const))(
    "is false for %s",
    (_label, value) => {
      expect(isNetworkLead(value as string | null | undefined)).toBe(false);
    },
  );
});

describe("isConsultingLead is unchanged by the third line", () => {
  it("is true for consulting and false for network", () => {
    // The branch that DIFFERS. Adding a third member is exactly when a
    // predicate written as `kind !== "remodel"` starts answering wrongly, and
    // this is the pairing that would expose it.
    expect(isConsultingLead("consulting")).toBe(true);
    expect(isConsultingLead("network")).toBe(false);
    expect(isConsultingLead(null)).toBe(false);
  });
});

describe("the compatibility sentinels do not read like answers", () => {
  /**
   * `leads` has NOT NULL columns written for a construction job. A network
   * enquiry cannot answer three of them, because nobody asked, so they are
   * filled with fixed sentinels rather than made nullable.
   *
   * ⛔ A PLAUSIBLE-LOOKING SENTINEL IS THE DEFECT. "Anytown" in
   * project_location is indistinguishable from a person typing it: in a raw
   * table dump, a CSV export, or an email to Alex it reads as a fact the
   * visitor supplied, and the only thing standing between it and a decision is
   * that every display surface remembered to branch on the business line
   * first. The sentinel has to fail that test on sight.
   *
   * The rule is asserted, not the string. Rewording it to
   * "n/a (network enquiry)" or "not applicable - network" must keep passing;
   * turning it into somewhere a person could be must not.
   */
  const CITY_STATE = /^\s*[A-Za-z][A-Za-z .'-]*,\s*(?:[A-Z]{2}|[A-Z][a-z]+)\s*$/;
  const NOT_APPLICABLE = /\b(?:n\/a|not applicable|none|no location)\b/i;

  it("the sentinel is not shaped like a place", () => {
    expect(
      CITY_STATE.test(NETWORK_LEAD_SENTINELS.projectLocation),
      `projectLocation "${NETWORK_LEAD_SENTINELS.projectLocation}" reads as a real place`,
    ).toBe(false);
  });

  it("the sentinel says, in words, that there is no answer", () => {
    expect(
      NETWORK_LEAD_SENTINELS.projectLocation,
      "the sentinel does not announce itself as a non-answer",
    ).toMatch(NOT_APPLICABLE);
  });

  it("the place detector really does recognise a place", () => {
    /**
     * VERIFY THE VERIFIER. The assertion above is a negative one, and a
     * regex that matched nothing would satisfy it forever. These are the
     * strings a plausible-looking sentinel would actually be written as, and
     * every one of them must trip the detector.
     */
    for (const place of [
      "Anytown, ST",
      "Sample City, ST",
      "Seaside, International",
      "Southgate, Statename",
    ]) {
      expect(CITY_STATE.test(place), `"${place}" was not recognised as a place`).toBe(
        true,
      );
    }
  });

  it("the sentinels are values the database enums actually permit", () => {
    // A sentinel the column rejects is a 500 on every network submission, and
    // it is the kind of thing that is only ever found by submitting one.
    expect(serviceTypes as readonly string[]).toContain(
      NETWORK_LEAD_SENTINELS.serviceType,
    );
    expect(budgetRanges as readonly string[]).toContain(
      NETWORK_LEAD_SENTINELS.estimatedBudget,
    );
  });

  it("the budget sentinel is the honest one, not a number", () => {
    // "not_sure" is the only band that is true. Any real band would be a
    // budget the enquirer never named, rendered on six surfaces as if they had.
    expect(NETWORK_LEAD_SENTINELS.estimatedBudget).toBe("not_sure");
  });
});
