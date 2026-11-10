import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { engagements } from "@/lib/db/schema/invoicing";
import { jurisdictionReviews } from "@/lib/db/schema/jurisdiction";

import { evaluateGate, statusRequiresGate } from "./gate";

/**
 * The server-side half of the jurisdiction gate: read the recorded review and
 * apply `evaluateGate` to it.
 *
 * ONE IMPLEMENTATION, TWO CHOKEPOINTS
 * Engagement status is the obvious one. Time entry is the one that actually
 * matters, and it was open: `createTimeEntry` never looked at the engagement's
 * status at all, so a draft engagement could accumulate hours and be invoiced
 * without ever passing through a billable status. Guarding only the status
 * would have produced a gate that reads well in the Blueprint and stops nothing.
 *
 * FAILURE IS REFUSAL
 * A read that throws denies. Same reasoning as `checkCommercialAuthority`:
 * "the database was having a bad moment" is the worst possible justification
 * for letting unscreened work become billable, and the cost of a wrong refusal
 * is one retry.
 *
 * REVIEW-NOTE, REVIEW-NOTE; verifiable condition REVIEW-NOTE.
 */

export async function readJurisdictionReview(engagementId: string) {
  const [row] = await db
    .select()
    .from(jurisdictionReviews)
    .where(eq(jurisdictionReviews.engagementId, engagementId))
    .limit(1);
  return row ?? null;
}

/**
 * Refusal message for putting an engagement into `status`, or null to allow.
 *
 * `engagementId` is null when the row does not exist yet, which is the create
 * path. A review cannot exist for an engagement that has no id, so creation
 * into a billable status is always refused and the operator forms the draft,
 * records the review, then activates. That ordering is the control.
 */
export async function refuseEngagementStatus(
  engagementId: string | null,
  status: string,
): Promise<string | null> {
  if (!statusRequiresGate(status)) return null;

  if (engagementId === null) {
    return "A new engagement starts as a draft. Record its jurisdiction review first, then set it active.";
  }

  let review: Awaited<ReturnType<typeof readJurisdictionReview>>;
  try {
    review = await readJurisdictionReview(engagementId);
  } catch (err) {
    console.error("[refuseEngagementStatus] review lookup failed", err);
    return "The jurisdiction review could not be read, so this engagement cannot be made billable right now. Try again.";
  }

  const verdict = evaluateGate(review);
  return verdict.permitted ? null : verdict.reason;
}

/**
 * Refusal message for logging time against `engagementId`, or null to allow.
 *
 * Checks the review directly rather than trusting the engagement's status.
 * Status is a column somebody can set; the review is the evidence. If those two
 * ever disagree, the evidence wins, and the disagreement is worth a loud
 * failure rather than a silent bill.
 */
export async function refuseTimeEntry(
  engagementId: string,
): Promise<string | null> {
  let review: Awaited<ReturnType<typeof readJurisdictionReview>>;
  let engagementStatus: string | null;
  try {
    const [eng] = await db
      .select({ status: engagements.status })
      .from(engagements)
      .where(eq(engagements.id, engagementId))
      .limit(1);
    engagementStatus = eng?.status ?? null;
    review = await readJurisdictionReview(engagementId);
  } catch (err) {
    console.error("[refuseTimeEntry] review lookup failed", err);
    return "The jurisdiction review could not be read, so time cannot be logged against this engagement right now. Try again.";
  }

  if (engagementStatus === null) return "That engagement no longer exists.";

  const verdict = evaluateGate(review);
  if (verdict.permitted) return null;

  return `Time cannot be logged against this engagement yet. ${verdict.reason}`;
}
