import { z } from "zod";

import {
  optionalEmail,
  optionalText,
  PHONE_REGEX,
  uuidField,
} from "./invoice-fields";

/**
 * Consulting clients (the "Bill to" block).
 *
 * The address fields are optional HERE and required at the ISSUE boundary
 * (billableClientSchema). Alex creates a client the moment a call ends,
 * often before he has an address; refusing to save the client would push him
 * back to a notepad. Refusing to ISSUE an invoice with a half-written bill-to
 * block is the constraint that actually matters.
 */

export const clientInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Give this client a short name you'll recognise in a list.")
    .max(160, "That name is too long."),
  contactName: z
    .string()
    .trim()
    .min(2, "Who is the invoice addressed to?")
    .max(120, "That name is too long."),
  companyName: optionalText(160),
  email: optionalEmail(),
  phone: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .refine(
      (v) => v === undefined || PHONE_REGEX.test(v),
      "Enter a phone number we can reach them at.",
    ),
  /**
   * The checkbox state only. The TIMESTAMP is always generated server-side in
   * the action - a browser clock is not evidence - and is written back to NULL
   * whenever the box is unticked or the number changes without a fresh tick.
   */
  phoneConsent: z.boolean().optional(),
  streetLine1: optionalText(160),
  streetLine2: optionalText(160),
  city: optionalText(120),
  state: optionalText(64),
  postalCode: optionalText(20),
  country: z.string().trim().max(80).default("United States"),
  /** INTERNAL. Never printed, never sent to the public invoice view. */
  notes: optionalText(4000),
  archived: z.boolean().default(false),
  /** Set when converting an inbound lead into a billable client. */
  leadId: uuidField.optional(),
});

export type ClientInput = z.infer<typeof clientInputSchema>;

/**
 * The stricter shape the ISSUE path runs. An invoice with a half-written
 * bill-to block is not a document anyone can pay or file.
 */
export const billableClientSchema = z.object({
  contactName: z.string().trim().min(2, "Add the billing contact's name."),
  streetLine1: z.string().trim().min(2, "Add the billing street address."),
  city: z.string().trim().min(2, "Add the billing city."),
  state: z.string().trim().min(2, "Add the billing state."),
  postalCode: z.string().trim().min(3, "Add the billing ZIP code."),
});

export type BillableClient = z.infer<typeof billableClientSchema>;
