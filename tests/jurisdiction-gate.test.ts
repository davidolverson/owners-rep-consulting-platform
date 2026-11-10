import { describe, expect, it } from "vitest";

import {
  evaluateGate,
  JURISDICTION_DISPOSITIONS,
  missingFields,
  statusRequiresGate,
  type JurisdictionDisposition,
  type JurisdictionReviewFacts,
} from "@/lib/jurisdiction/gate";

/**
 * REVIEW-NOTE, the verifiable condition behind REVIEW-NOTE.
 *
 * The rule being tested is "a determination that was not recorded was not
 * made", so most of this file is about the ways a review can fail to say
 * anything while still existing. The permitted cases are the short part.
 *
 * The negative cases matter more than the positive one here. A gate that
 * returns `permitted: false` for everything would pass a naive happy-path test
 * suite and also be useless, so every disposition is asserted individually
 * rather than through "not permitted" in aggregate.
 */

/** A complete, permitting review. Each test spoils exactly one thing. */
function completeReview(
  overrides: Partial<JurisdictionReviewFacts> = {},
): JurisdictionReviewFacts {
  return {
    clientCountry: "Canada",
    clientRegion: "Ontario",
    projectCountry: "Canada",
    projectRegion: "Ontario",
    deliveryMode: "remote",
    offer: "Consultation",
    activities: "Review three bids and produce a written levelling summary.",
    regulatedActivities: "None identified. No supervision, no design, no brokerage.",
    licensingDetermination: null,
    travelAuthorisationDetermination: null,
    privacyConsideration: "Contact details only, held in the US. No transfer beyond hosting.",
    sanctionsConsideration: "Client screened, no match.",
    taxConsideration: null,
    disposition: "proceed",
    boundedScopeLimitation: null,
    reviewedBy: "owner@example.com",
    reviewedAt: new Date("2026-08-07T18:00:00Z"),
    ...overrides,
  };
}

describe("the jurisdiction gate permits work", () => {
  it("allows a complete proceed", () => {
    const verdict = evaluateGate(completeReview());
    expect(verdict.permitted).toBe(true);
  });

  it("allows bounded scope when the bound is actually recorded", () => {
    const verdict = evaluateGate(
      completeReview({
        disposition: "proceed_with_bounded_scope",
        boundedScopeLimitation:
          "Document review only. No site attendance and no contractor direction.",
      }),
    );
    expect(verdict.permitted).toBe(true);
    if (verdict.permitted) {
      expect(verdict.disposition).toBe("proceed_with_bounded_scope");
    }
  });

  it("does not require the conditional determinations on a domestic remote engagement", () => {
    // licensing, travel, and tax are all null in the fixture. Requiring text in
    // each would train the reviewer to type "n/a" until the gate stopped being
    // read, which is a worse failure than leaving them optional.
    const verdict = evaluateGate(
      completeReview({ clientCountry: "United States", projectCountry: "United States" }),
    );
    expect(verdict.permitted).toBe(true);
  });
});

describe("the jurisdiction gate refuses work", () => {
  it("refuses when no review exists at all", () => {
    const verdict = evaluateGate(null);
    expect(verdict.permitted).toBe(false);
    if (!verdict.permitted) {
      expect(verdict.reason).toMatch(/no jurisdiction review/i);
    }
  });

  it("refuses undefined the same way as null", () => {
    expect(evaluateGate(undefined).permitted).toBe(false);
  });

  it("refuses while the disposition is still pending", () => {
    const verdict = evaluateGate(completeReview({ disposition: "pending" }));
    expect(verdict.permitted).toBe(false);
    if (!verdict.permitted) expect(verdict.missing).toContain("final disposition");
  });

  /**
   * The three recorded "no" answers. Each is asserted separately because the
   * whole value of writing them down is that they cannot later be treated as
   * interchangeable with a shrug.
   */
  it.each([
    ["local_review_required", /local professional or counsel/i],
    ["refer", /referred/i],
    ["decline", /decline/i],
  ] as const)("refuses a recorded %s decision", (disposition, expected) => {
    const verdict = evaluateGate(
      completeReview({ disposition: disposition as JurisdictionDisposition }),
    );
    expect(verdict.permitted).toBe(false);
    if (!verdict.permitted) expect(verdict.reason).toMatch(expected);
  });

  it("refuses bounded scope with no bound recorded", () => {
    const verdict = evaluateGate(
      completeReview({
        disposition: "proceed_with_bounded_scope",
        boundedScopeLimitation: null,
      }),
    );
    expect(verdict.permitted).toBe(false);
    if (!verdict.permitted) {
      expect(verdict.missing.join(" ")).toMatch(/scope limitation/i);
    }
  });

  it("refuses bounded scope whose bound is only whitespace", () => {
    const verdict = evaluateGate(
      completeReview({
        disposition: "proceed_with_bounded_scope",
        boundedScopeLimitation: "   \n  ",
      }),
    );
    expect(verdict.permitted).toBe(false);
  });

  it("refuses when attribution is missing", () => {
    expect(evaluateGate(completeReview({ reviewedBy: null })).permitted).toBe(false);
    expect(evaluateGate(completeReview({ reviewedAt: null })).permitted).toBe(false);
  });

  /**
   * Every always-required field, one at a time. A loop rather than nine tests
   * because the interesting property is that NONE of them can be skipped, and a
   * hand-written list would quietly drift from the implementation's.
   */
  it.each([
    "clientCountry",
    "projectCountry",
    "deliveryMode",
    "offer",
    "activities",
    "regulatedActivities",
    "privacyConsideration",
    "sanctionsConsideration",
    "reviewedBy",
  ] as const)("refuses when %s is absent", (field) => {
    expect(evaluateGate(completeReview({ [field]: null })).permitted).toBe(false);
  });

  it("treats whitespace as absent, not as an answer", () => {
    expect(
      evaluateGate(completeReview({ sanctionsConsideration: "   " })).permitted,
    ).toBe(false);
  });

  it("reports every missing field at once rather than one per attempt", () => {
    const missing = missingFields(
      completeReview({
        clientCountry: null,
        activities: null,
        disposition: "pending",
      }),
    );
    expect(missing.length).toBeGreaterThanOrEqual(3);
    expect(missing).toContain("client country");
  });

  it("never permits anything outside the two permitting dispositions", () => {
    // Guards the set itself: adding a disposition to the enum must not
    // accidentally make it permissive. Each candidate is given the most
    // favourable otherwise-complete review it could have, including the bound
    // that bounded scope requires, so anything refused here is refused on the
    // disposition alone and not on a missing field.
    const permitted = JURISDICTION_DISPOSITIONS.filter(
      (d) =>
        evaluateGate(
          completeReview({
            disposition: d,
            boundedScopeLimitation: "Document review only.",
          }),
        ).permitted,
    );
    expect(permitted).toEqual(["proceed", "proceed_with_bounded_scope"]);
  });
});

describe("which engagement statuses need the gate", () => {
  it("gates the billable states", () => {
    expect(statusRequiresGate("active")).toBe(true);
    // on_hold is accepted work that is paused. Treating it as harmless would
    // leave an unscreened engagement one dropdown away from billable.
    expect(statusRequiresGate("on_hold")).toBe(true);
  });

  it("leaves draft and the terminal states alone", () => {
    expect(statusRequiresGate("draft")).toBe(false);
    expect(statusRequiresGate("completed")).toBe(false);
    expect(statusRequiresGate("archived")).toBe(false);
  });
});
