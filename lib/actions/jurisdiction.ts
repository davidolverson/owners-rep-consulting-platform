"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { engagements } from "@/lib/db/schema/invoicing";
import { jurisdictionReviews } from "@/lib/db/schema/jurisdiction";
import {
  jurisdictionReviewInputSchema,
  type JurisdictionReviewInput,
} from "@/lib/validators/jurisdiction";

/**
 * Record or update the jurisdiction review for one engagement.
 *
 * ATTRIBUTION IS NOT USER INPUT
 * `reviewedBy` and `reviewedAt` come from the session and the server clock, not
 * from the form. A determination is only worth anything if it is attributable
 * to a person, and a field the submitter controls is not attribution. Same
 * reason `site_setting_changes` records the actor server-side.
 *
 * RE-REVIEW OVERWRITES, AND THAT IS DELIBERATE
 * One review per engagement, updated in place when facts change, with the
 * reviewer and time reset each save. The alternative, an append-only history,
 * is the better long-term shape and is worth building when the practice has
 * enough engagements to need it; it is not worth blocking the gate on now. What
 * matters today is that a current, attributable determination exists before
 * money moves.
 */

export type JurisdictionActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export async function saveJurisdictionReview(
  input: unknown,
): Promise<JurisdictionActionResult> {
  const session = await requireSession();

  const parsed = jurisdictionReviewInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }

  const values = toRow(parsed.data, session.user.email);

  try {
    const [engagement] = await db
      .select({ clientId: engagements.clientId })
      .from(engagements)
      .where(eq(engagements.id, parsed.data.engagementId))
      .limit(1);
    if (!engagement) return { ok: false, error: "That engagement no longer exists." };

    const [row] = await db
      .insert(jurisdictionReviews)
      .values(values)
      .onConflictDoUpdate({
        target: jurisdictionReviews.engagementId,
        set: { ...values, updatedAt: new Date() },
      })
      .returning({ id: jurisdictionReviews.id });

    revalidatePath(`/admin/clients/${engagement.clientId}`);
    revalidatePath(
      `/admin/clients/${engagement.clientId}/engagements/${parsed.data.engagementId}`,
    );
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("saveJurisdictionReview failed", err);
    return { ok: false, error: "Couldn't save that review. Try again." };
  }
}

function toRow(input: JurisdictionReviewInput, reviewerEmail: string) {
  return {
    engagementId: input.engagementId,
    clientCountry: input.clientCountry,
    clientRegion: input.clientRegion ?? null,
    projectCountry: input.projectCountry,
    projectRegion: input.projectRegion ?? null,
    deliveryMode: input.deliveryMode,
    offer: input.offer,
    activities: input.activities,
    regulatedActivities: input.regulatedActivities,
    licensingDetermination: input.licensingDetermination ?? null,
    travelAuthorisationDetermination:
      input.travelAuthorisationDetermination ?? null,
    privacyConsideration: input.privacyConsideration,
    sanctionsConsideration: input.sanctionsConsideration,
    taxConsideration: input.taxConsideration ?? null,
    disposition: input.disposition,
    boundedScopeLimitation: input.boundedScopeLimitation ?? null,
    reviewedBy: reviewerEmail,
    reviewedAt: new Date(),
  };
}
