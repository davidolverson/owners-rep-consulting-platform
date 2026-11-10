import { z } from "zod";

import {
  dollarsToCents,
  isoDateField,
  optionalText,
  percentToBps,
  uuidField,
} from "./invoice-fields";

/**
 * An engagement is one named piece of work for one client. Its title is the
 * string that prints in the "Product or service" column, and it carries the two
 * numbers an invoice snapshots at build time: the hourly rate and the agreed
 * expense markup.
 */

export const engagementStatuses = [
  "draft",
  "active",
  "on_hold",
  "completed",
  "archived",
] as const;

export type EngagementStatus = (typeof engagementStatuses)[number];

export const engagementStatusLabels: Record<EngagementStatus, string> = {
  draft: "Draft",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
};

export const engagementInputSchema = z
  .object({
    clientId: uuidField,
    title: z
      .string()
      .trim()
      .min(2, "Name the engagement - this is what prints on the invoice.")
      .max(160, "That title is too long for the invoice column."),
    code: z
      .string()
      .trim()
      .max(24, "Keep the code under 24 characters.")
      .optional()
      .transform((v) => (v === "" ? undefined : v))
      .refine(
        (v) => v === undefined || /^[A-Za-z0-9-]+$/.test(v),
        "Use letters, numbers and hyphens only.",
      ),
    description: optionalText(4000),
    /** Raw dollar string, e.g. "200" or "200.00". Parsed to CENTS. */
    hourlyRate: dollarsToCents(),
    /** Raw percent string, e.g. "12" or "12.5". Parsed to BASIS POINTS. */
    markupPercent: percentToBps(),
    defaultTermsNetDays: z
      .number()
      .int("Terms must be a whole number of days.")
      .min(0, "Terms cannot be negative.")
      .max(365, "Terms longer than a year need a written contract, not a form."),
    status: z.enum(engagementStatuses),
    startDate: isoDateField().optional(),
    endDate: isoDateField().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.hourlyRate < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["hourlyRate"],
        message: "The hourly rate cannot be negative.",
      });
    }
    if (value.startDate && value.endDate && value.endDate < value.startDate) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "The end date is before the start date.",
      });
    }
  })
  .transform((value) => ({
    clientId: value.clientId,
    title: value.title,
    code: value.code,
    description: value.description,
    hourlyRateCents: value.hourlyRate,
    expenseMarkupBps: value.markupPercent,
    defaultTermsNetDays: value.defaultTermsNetDays,
    status: value.status,
    startDate: value.startDate,
    endDate: value.endDate,
  }));

export type EngagementInput = z.infer<typeof engagementInputSchema>;
