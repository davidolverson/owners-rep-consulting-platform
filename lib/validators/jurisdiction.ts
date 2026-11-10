import { z } from "zod";

import { JURISDICTION_DISPOSITIONS } from "@/lib/jurisdiction/gate";

/**
 * Input shape for recording a jurisdiction review.
 *
 * Validation here is about completeness and attribution, never about legal
 * correctness. Nothing in this schema knows what any jurisdiction requires, and
 * nothing in it should ever learn: a validator that rejected "Ontario" for the
 * wrong reason would be a legal opinion delivered by a regex.
 *
 * The one cross-field rule is the bounded-scope one, and it exists because a
 * limitation nobody wrote down cannot be honoured later.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const optionalText = z
  .string()
  .trim()
  .max(4000)
  .optional()
  .transform((v) => (v === "" ? undefined : v));

export const jurisdictionDeliveryModes = ["remote", "on_site", "mixed"] as const;

export const jurisdictionReviewInputSchema = z
  .object({
    engagementId: z.string().uuid(),

    clientCountry: trimmed(80),
    clientRegion: z.string().trim().max(120).optional(),
    projectCountry: trimmed(80),
    projectRegion: z.string().trim().max(120).optional(),

    deliveryMode: z.enum(jurisdictionDeliveryModes),
    offer: trimmed(160),
    activities: trimmed(4000),
    /**
     * Required, unlike the conditional determinations below. "None identified"
     * is a real answer and takes two seconds; a blank is indistinguishable from
     * never having considered the question.
     */
    regulatedActivities: trimmed(4000),

    licensingDetermination: optionalText,
    travelAuthorisationDetermination: optionalText,
    privacyConsideration: trimmed(4000),
    sanctionsConsideration: trimmed(4000),
    taxConsideration: optionalText,

    disposition: z.enum(JURISDICTION_DISPOSITIONS),
    boundedScopeLimitation: optionalText,
  })
  .refine(
    (v) =>
      v.disposition !== "proceed_with_bounded_scope" ||
      (v.boundedScopeLimitation !== undefined &&
        v.boundedScopeLimitation.length > 0),
    {
      path: ["boundedScopeLimitation"],
      message:
        "A bounded-scope decision has to say what the bound is, or it is just a proceed.",
    },
  );

export type JurisdictionReviewInput = z.infer<typeof jurisdictionReviewInputSchema>;
