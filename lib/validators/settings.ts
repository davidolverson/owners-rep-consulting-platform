import { z } from "zod";

import { dollarsToCents } from "./invoice-fields";

/**
 * Bounds are a sanity rail, not a business rule - $1 catches an empty/typo
 * submission, $2,000/hr catches a stray extra digit. Neither is a real limit
 * on what Alex could reasonably charge.
 */
export const MIN_HOURLY_RATE_CENTS = 100; // $1.00
export const MAX_HOURLY_RATE_CENTS = 200_000; // $2,000.00

/**
 * The site-wide published hourly rate. Same raw-string-in, cents-out rule as
 * every other money field: parsed once, on submit, never re-derived while
 * someone is typing.
 */
export const settingsInputSchema = z.object({
  hourlyRate: dollarsToCents().refine(
    (cents) => cents >= MIN_HOURLY_RATE_CENTS && cents <= MAX_HOURLY_RATE_CENTS,
    `Enter a rate between $${(MIN_HOURLY_RATE_CENTS / 100).toFixed(2)} and $${(MAX_HOURLY_RATE_CENTS / 100).toFixed(2)}.`,
  ),
});

export type SettingsInput = z.infer<typeof settingsInputSchema>;
