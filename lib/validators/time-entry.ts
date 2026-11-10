import { z } from "zod";

import {
  dollarsToCents,
  hoursToHundredths,
  pastIsoDateField,
  uuidField,
} from "./invoice-fields";

/** Guard against a paste accident turning into a 5,000-row transaction. */
export const MAX_BULK_TIME_ENTRIES = 50;

export const timeEntryInputSchema = z
  .object({
    engagementId: uuidField,
    workDate: pastIsoDateField("When was this work done?"),
    /** Raw string: "8.25", "11", "0.5", or "8:15". Parsed to HUNDREDTHS. */
    hours: hoursToHundredths(),
    /**
     * The client-facing narrative. This is the product: the reference invoice
     * this system was specified against carries two to six sentences per row,
     * and a client who can read what they are paying for pays faster.
     */
    description: z
      .string()
      .trim()
      .min(3, "Say what you did - the client reads this line.")
      .max(4000, "Please trim this under 4,000 characters."),
    /** Optional per-entry rate, e.g. travel at half rate. Raw dollars -> cents. */
    rateOverride: dollarsToCents().optional(),
    billable: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    if (value.rateOverride !== undefined && value.rateOverride < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["rateOverride"],
        message: "A rate override cannot be negative.",
      });
    }
  })
  .transform((value) => ({
    engagementId: value.engagementId,
    workDate: value.workDate,
    hoursHundredths: value.hours,
    description: value.description,
    rateCentsOverride: value.rateOverride ?? null,
    billable: value.billable,
  }));

export type TimeEntryInput = z.infer<typeof timeEntryInputSchema>;

/** The multi-row quick-log grid. */
export const bulkTimeEntrySchema = z.object({
  entries: z
    .array(timeEntryInputSchema)
    .min(1, "Add at least one line.")
    .max(MAX_BULK_TIME_ENTRIES, `Log at most ${MAX_BULK_TIME_ENTRIES} lines at a time.`),
});

export type BulkTimeEntryInput = z.infer<typeof bulkTimeEntrySchema>;
