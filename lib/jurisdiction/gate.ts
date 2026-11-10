/**
 * Whether a recorded jurisdiction review permits an engagement to become
 * active and billable.
 *
 * PURE ON PURPOSE
 * No database, no session, no clock. The server action supplies a row and this
 * decides. That keeps the rule testable directly against every disposition and
 * every incomplete shape, rather than only through whatever combination a
 * fixture happens to produce.
 *
 * THE RULE, IN ONE LINE
 * A determination that was not recorded was not made.
 *
 * Everything below follows from that. An absent review is not a permissive
 * default, a `pending` review is not a quiet yes, and a bounded scope with no
 * bound written down is not a bounded scope. Each of those is a state where it
 * would be easy to let work start and impossible, later, to show that anybody
 * decided it was allowed.
 *
 * WHAT THIS DOES NOT DO
 * It does not know the law anywhere. It never inspects the country or region
 * to reach a conclusion, and no future version should. The fields are recorded
 * so a human's determination is attributable and reviewable; the software only
 * checks that the human actually filled them in and signed the result.
 *
 * REVIEW-NOTE, REVIEW-NOTE; verifiable condition REVIEW-NOTE.
 */

export const JURISDICTION_DISPOSITIONS = [
  "pending",
  "proceed",
  "proceed_with_bounded_scope",
  "local_review_required",
  "refer",
  "decline",
] as const;

export type JurisdictionDisposition = (typeof JURISDICTION_DISPOSITIONS)[number];

/**
 * Only these two let work begin. `local_review_required`, `refer`, and
 * `decline` are each a recorded decision that the practice is NOT clear to
 * proceed as things stand, and the whole point of writing them down is that
 * they cannot then be treated as a shrug.
 */
const PERMITTING: ReadonlySet<JurisdictionDisposition> = new Set([
  "proceed",
  "proceed_with_bounded_scope",
]);

/** The shape the guard needs. Deliberately narrower than the database row. */
export type JurisdictionReviewFacts = {
  clientCountry: string | null;
  clientRegion: string | null;
  projectCountry: string | null;
  projectRegion: string | null;
  deliveryMode: string | null;
  offer: string | null;
  activities: string | null;
  regulatedActivities: string | null;
  licensingDetermination: string | null;
  travelAuthorisationDetermination: string | null;
  privacyConsideration: string | null;
  sanctionsConsideration: string | null;
  taxConsideration: string | null;
  disposition: JurisdictionDisposition | null;
  boundedScopeLimitation: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | string | null;
};

export type GateVerdict =
  | { permitted: true; disposition: "proceed" | "proceed_with_bounded_scope" }
  | { permitted: false; reason: string; missing: string[] };

/** Blank, whitespace, and null are the same thing: nobody wrote anything. */
function absent(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === "";
}

/**
 * The fields that must carry an answer on every engagement, wherever it is.
 *
 * Privacy and sanctions are here rather than in the conditional set because
 * they are not conditional: every engagement processes personal data, and the
 * entity and its owner are United States persons on every engagement including
 * the domestic ones. "Not applicable" is a fine answer to record. Silence is
 * not, because silence is indistinguishable from not having looked.
 *
 * The conditional determinations (licensing, travel and work authorisation,
 * tax) are deliberately absent from this list. Requiring text in every one of
 * them on a Anytown engagement would train the reviewer to type "n/a" nine
 * times, and a gate that is mostly noise stops being read.
 */
const ALWAYS_REQUIRED: ReadonlyArray<{
  key: keyof JurisdictionReviewFacts;
  label: string;
}> = [
  { key: "clientCountry", label: "client country" },
  { key: "projectCountry", label: "project country" },
  { key: "deliveryMode", label: "remote or on-site" },
  { key: "offer", label: "intended Offer" },
  { key: "activities", label: "activities actually to be performed" },
  { key: "regulatedActivities", label: "regulated-activity assessment" },
  { key: "privacyConsideration", label: "privacy and data-transfer consideration" },
  { key: "sanctionsConsideration", label: "sanctions and restricted-party consideration" },
  { key: "reviewedBy", label: "reviewer identity" },
];

/**
 * Is every field a complete review needs actually filled in?
 *
 * Reported separately from the disposition so the caller can tell "nobody has
 * finished this yet" apart from "somebody finished it and the answer was no".
 * Those are different conversations and they deserve different messages.
 */
export function missingFields(facts: JurisdictionReviewFacts): string[] {
  const missing: string[] = [];

  for (const { key, label } of ALWAYS_REQUIRED) {
    if (absent(facts[key] as string | null)) missing.push(label);
  }

  if (facts.reviewedAt === null || facts.reviewedAt === undefined) {
    missing.push("review time");
  }

  if (facts.disposition === null || facts.disposition === "pending") {
    missing.push("final disposition");
  }

  if (
    facts.disposition === "proceed_with_bounded_scope" &&
    absent(facts.boundedScopeLimitation)
  ) {
    missing.push("the recorded scope limitation the bounded-scope decision depends on");
  }

  return missing;
}

/**
 * The guard. `review` is null when no review row exists at all, which is the
 * case this is most concerned with: the engagement nobody screened, created by
 * somebody who did not know the gate existed.
 */
export function evaluateGate(
  review: JurisdictionReviewFacts | null | undefined,
): GateVerdict {
  if (!review) {
    return {
      permitted: false,
      reason:
        "This engagement has no jurisdiction review. One is required before it can become active or billable.",
      missing: ["the entire jurisdiction review"],
    };
  }

  const missing = missingFields(review);
  if (missing.length > 0) {
    return {
      permitted: false,
      reason: `The jurisdiction review is incomplete. Still needed: ${missing.join(", ")}.`,
      missing,
    };
  }

  const disposition = review.disposition as JurisdictionDisposition;
  if (!PERMITTING.has(disposition)) {
    return {
      permitted: false,
      reason: explainRefusal(disposition),
      missing: [],
    };
  }

  return {
    permitted: true,
    disposition: disposition as "proceed" | "proceed_with_bounded_scope",
  };
}

/** What to tell the person in front of the screen, per recorded decision. */
function explainRefusal(disposition: JurisdictionDisposition): string {
  switch (disposition) {
    case "local_review_required":
      return "The jurisdiction review records that local professional or counsel review is required first. Resolve that, then update the disposition.";
    case "refer":
      return "The jurisdiction review records that this work should be referred out. A referred engagement cannot be made active here.";
    case "decline":
      return "The jurisdiction review records a decision to decline this work. A declined engagement cannot be made active.";
    case "pending":
      return "The jurisdiction review has not been decided yet.";
    default:
      return "The jurisdiction review does not permit this engagement to become active.";
  }
}

/**
 * Statuses that mean the engagement is live enough to bill against.
 *
 * `on_hold` is included on purpose. Held work is accepted work that is paused,
 * and time can be logged against it the moment it resumes; treating it as
 * harmless would leave an unscreened engagement one dropdown change away from
 * billable, with no gate in the path.
 */
const BILLABLE_STATUSES: ReadonlySet<string> = new Set(["active", "on_hold"]);

export function statusRequiresGate(status: string): boolean {
  return BILLABLE_STATUSES.has(status);
}
