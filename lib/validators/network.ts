import { z } from "zod";

import {
  checkDestinationUrl,
  NETWORK_KEYS,
  type NetworkKey,
} from "@/lib/network";

/**
 * CMS validation for a network entry.
 *
 * Three rules here are not stylistic and are repeated in the database as CHECK
 * constraints (lib/db/schema/network.ts): a price needs its qualification, an
 * image needs its alt text, and a confirmation needs a person. This layer
 * exists to say WHICH field is wrong in the editor; the database layer exists
 * because an admin with two tabs open is not a validation boundary.
 *
 * `priceConfirmed` is a boolean here and a timestamp+identity in the database
 * on purpose. The confirming actor is taken from the session by the action -
 * never from the form - so a confirmation cannot be attributed to somebody who
 * did not make it.
 */

const trimmed = (max: number) => z.string().trim().max(max);

export const networkEntryInputSchema = z
  .object({
    key: z.enum(NETWORK_KEYS, {
      message: "Pick one of the five locked destinations.",
    }),
    title: trimmed(120).min(2, "Add the destination name."),
    eyebrow: trimmed(120).min(2, "Add the eyebrow line."),
    relationshipLabel: trimmed(160).min(
      2,
      "Say what this destination is to Acme Advisory.",
    ),
    summary: trimmed(500).min(20, "One or two sentences, please."),
    locationLabel: trimmed(160).optional(),
    externalUrl: trimmed(500).min(1, "Add the destination link."),
    primaryCtaLabel: trimmed(80).min(2, "Label the primary button."),
    secondaryCtaEnabled: z.boolean(),

    priceLabel: trimmed(160).optional(),
    priceQualification: trimmed(2000).optional(),
    priceSourceNote: trimmed(2000).optional(),
    /** ISO date (yyyy-mm-dd) from a date input, or empty. */
    priceValidThrough: trimmed(10).optional(),
    /**
     * Ticked by the person who checked the number. The action stamps the
     * timestamp and copies the session email; the form never sends either.
     */
    priceConfirmed: z.boolean(),

    imageKey: trimmed(160).optional(),
    imageAlt: trimmed(240).optional(),
    mediaRightsNote: trimmed(2000).optional(),

    disclosure: trimmed(2000).optional(),
    displayOrder: z.number().int().min(0).max(9999),
    featured: z.boolean(),
    published: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const url = checkDestinationUrl(v.key, v.externalUrl);
    if (!url.ok) {
      ctx.addIssue({
        code: "custom",
        path: ["externalUrl"],
        message: url.reason,
      });
    }

    if (v.priceLabel?.trim()) {
      if (!v.priceQualification?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["priceQualification"],
          message:
            "A published figure needs the words that qualify it. This is not optional.",
        });
      }
      if (!v.priceSourceNote?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["priceSourceNote"],
          message: "Record where the number came from before it can publish.",
        });
      }
    } else {
      if (v.priceConfirmed) {
        ctx.addIssue({
          code: "custom",
          path: ["priceConfirmed"],
          message: "There is no price to confirm.",
        });
      }
    }

    if (v.priceValidThrough?.trim()) {
      const d = new Date(`${v.priceValidThrough}T23:59:59Z`);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({
          code: "custom",
          path: ["priceValidThrough"],
          message: "That is not a date.",
        });
      }
    }

    if (v.imageKey?.trim()) {
      if (!v.imageAlt?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["imageAlt"],
          message: "Describe the image for someone who cannot see it.",
        });
      }
      if (!v.mediaRightsNote?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["mediaRightsNote"],
          message:
            "Record the licence or permission for this image before it publishes.",
        });
      }
    }
  });

export type NetworkEntryInput = z.infer<typeof networkEntryInputSchema>;

/**
 * The destination a visitor named on the public intake.
 *
 * A query string put it there, so it is validated against the locked key list
 * here and against the PUBLISHED rows in the action. Neither check alone is
 * enough: the list stops arbitrary strings, and the publication check stops a
 * real key being used to raise interest in a destination that is still a draft.
 */
export const networkInterestKeySchema = z.enum(NETWORK_KEYS, {
  message: "Pick which destination you are asking about.",
});

export const networkRequestTypes = [
  "information",
  "introduction",
  "consulting",
] as const;
export type NetworkRequestType = (typeof networkRequestTypes)[number];

/**
 * What the visitor is asking for, in their words on the form.
 *
 * "Introduction" deliberately does not promise one. BUSINESS_SCOPE: do not
 * promise a warm introduction unless Alex confirms that workflow.
 */
export const networkRequestTypeLabels: Record<NetworkRequestType, string> = {
  information: "Send me information",
  introduction: "Ask Alex for an introduction",
  consulting: "I want to hire Alex for advice",
};

export type { NetworkKey };
