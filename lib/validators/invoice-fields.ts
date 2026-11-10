import { z } from "zod";

import { isIsoDate, todayIso } from "@/lib/invoicing/dates";
import {
  parseDollarsToCents,
  parseHoursToHundredths,
  parsePercentToBps,
} from "@/lib/invoicing/money";

/**
 * Shared Zod field builders for the invoicing forms.
 *
 * Money and hours arrive as RAW STRINGS and are parsed exactly once, here, on
 * submit. They are never parsed while the user types: a controlled input whose
 * value is re-derived by parsing its own state eats the decimal separator, and
 * that is how "22.50" gets published as $2,250.
 *
 * Every one of these REFUSES rather than rounds. Three decimal places is a
 * validation error with a sentence a human can act on, not a silent change to
 * what someone typed on a document a client is about to pay.
 */

/** Raw dollar string in, integer CENTS out. */
export function dollarsToCents() {
  return z.string().transform((raw, ctx): number => {
    const parsed = parseDollarsToCents(raw);
    if (!parsed.ok) {
      ctx.addIssue({ code: "custom", message: parsed.error });
      return z.NEVER;
    }
    return parsed.value;
  });
}

/** Raw hours string ("8.25", "11", "8:15") in, integer HUNDREDTHS out. */
export function hoursToHundredths() {
  return z.string().transform((raw, ctx): number => {
    const parsed = parseHoursToHundredths(raw);
    if (!parsed.ok) {
      ctx.addIssue({ code: "custom", message: parsed.error });
      return z.NEVER;
    }
    return parsed.value;
  });
}

/** Raw percent string ("12", "12.5") in, integer BASIS POINTS out. */
export function percentToBps() {
  return z.string().transform((raw, ctx): number => {
    const parsed = parsePercentToBps(raw);
    if (!parsed.ok) {
      ctx.addIssue({ code: "custom", message: parsed.error });
      return z.NEVER;
    }
    return parsed.value;
  });
}

/** A calendar date, "YYYY-MM-DD". Shape and real-calendar existence both checked. */
export function isoDateField(message = "Pick a date.") {
  return z.string().trim().refine(isIsoDate, message);
}

/**
 * A calendar date that must not be meaningfully in the future.
 *
 * One day of slack, deliberately: a mistyped YEAR is otherwise invisible - it
 * validates, saves, and quietly lands the work in 2027 - while someone logging
 * tomorrow's site visit from a laptop an hour ahead of Anytown is a real thing
 * that must not be blocked.
 */
export function pastIsoDateField(message = "Pick a date.") {
  return isoDateField(message).refine(
    (value) => value <= addOneDay(todayIso()),
    "That date is in the future - check the year.",
  );
}

function addOneDay(iso: string): string {
  const ms = Date.UTC(
    Number(iso.slice(0, 4)),
    Number(iso.slice(5, 7)) - 1,
    Number(iso.slice(8, 10)),
  );
  const next = new Date(ms + 86_400_000);
  return `${String(next.getUTCFullYear()).padStart(4, "0")}-${String(
    next.getUTCMonth() + 1,
  ).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

/** Trimmed optional text that treats "" as "not provided". */
export function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Please keep this under ${max} characters.`)
    .optional()
    .transform((v) => (v === "" ? undefined : v));
}

/** Optional email that treats "" as "not provided". */
export function optionalEmail() {
  return z
    .string()
    .trim()
    .toLowerCase()
    .max(255)
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .refine(
      (v) => v === undefined || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "Enter a valid email address.",
    );
}

/** Permissive US phone, matching lib/validators/lead.ts. */
export const PHONE_REGEX = /^[+()\-.\s\d]{7,32}$/;

export const uuidField = z.string().uuid("That record could not be found.");
