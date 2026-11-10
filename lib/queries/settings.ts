import { desc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  HOURLY_RATE_SETTING_KEY,
  siteSettingChanges,
  siteSettings,
  type SiteSettingChange,
} from "@/lib/db/schema/content";
import { DEFAULT_HOURLY_RATE_CENTS } from "@/lib/invoicing/settings";
import { buildPublishedRate, type PublishedRate } from "@/lib/rate";

const SETTINGS_ROW_ID = "singleton";

/**
 * Where the rate we are about to publish actually came from.
 *
 * This distinction is the whole point. Every case previously returned the same
 * bare number, so a page rendering $350 could not tell "Alex set $350" apart
 * from "the database is down and $350 is a guess". For a marketing page that
 * matters little. For the screen where Alex creates a binding engagement, it
 * is the difference between a price and a rumour.
 *
 *  live         - the settings row was read and holds an operator-set value.
 *  default      - the row was read, holds nothing, AND no rate change has ever
 *                 been recorded. Nobody has moved the rate, so the coded
 *                 baseline IS the approved rate. Confirmed, and safe to bill.
 *  inconsistent - the row holds nothing but the audit history says the rate WAS
 *                 changed. The live value has been deleted, nulled, or restored
 *                 from something that predates the change. Calling the baseline
 *                 "approved" here would quietly revert an approved price, so
 *                 this is never confirmed.
 *  unverifiable - the live value is absent and the history could not be read,
 *                 so an innocent never-set and a lost approval look identical.
 *                 Not knowing is not the same as knowing there is nothing.
 *  unavailable  - the settings read itself threw.
 *
 * Only "live" and "default" are confirmed. Everything else still renders a
 * price and still refuses to price a commitment.
 */
export type RateSource =
  | "live"
  | "default"
  | "inconsistent"
  | "unverifiable"
  | "unavailable";

export type RateReading = {
  rate: PublishedRate;
  source: RateSource;
  /** Do not create a priced commitment from a reading where this is false. */
  isConfirmed: boolean;
};

/**
 * The gateway. One read, one place that decides what a failure means.
 *
 * WHY THE ABSENT-VALUE PATH COSTS A SECOND QUERY
 * It only runs when the live value is missing, which should be never. The
 * alternative is assuming an absent value means "never set", and that
 * assumption is wrong in exactly the case that matters: a rate raised to $425
 * whose settings row is later dropped, nulled, or restored from an older
 * backup would silently go back to publishing $350 as though somebody had
 * approved it. The audit history is what tells "never set" apart from
 * "the record of an approved price is gone".
 */
export async function readPublishedRate(): Promise<RateReading> {
  let cents: number | null | undefined;
  try {
    const [row] = await db
      .select({ hourlyRateCents: siteSettings.hourlyRateCents })
      .from(siteSettings)
      .where(eq(siteSettings.id, SETTINGS_ROW_ID))
      .limit(1);
    cents = row?.hourlyRateCents;
  } catch (err) {
    console.error("[readPublishedRate] settings read failed", err);
    return degraded("unavailable", DEFAULT_HOURLY_RATE_CENTS);
  }

  if (cents !== null && cents !== undefined) {
    return {
      rate: buildPublishedRate(cents),
      source: "live",
      isConfirmed: true,
    };
  }

  // The live value is absent. Whether that is innocent depends entirely on
  // whether it was ever set.
  let lastChange: SiteSettingChange | null;
  try {
    lastChange = await readLastRateChange();
  } catch (err) {
    console.error("[readPublishedRate] history read failed", err);
    return degraded("unverifiable", DEFAULT_HOURLY_RATE_CENTS);
  }

  if (lastChange === null) {
    return {
      rate: buildPublishedRate(DEFAULT_HOURLY_RATE_CENTS),
      source: "default",
      isConfirmed: true,
    };
  }

  // A rate WAS approved and the live record of it is gone. Serve the last value
  // the audit trail says was approved rather than the coded baseline: it is the
  // closer of the two to the truth, and dropping a client-facing price back to
  // the shipping default because a row went missing is worse than showing a
  // number we have already flagged as unconfirmed.
  return degraded("inconsistent", lastChange.newValueCents);
}

function degraded(source: RateSource, cents: number): RateReading {
  return { rate: buildPublishedRate(cents), source, isConfirmed: false };
}

/**
 * The live published hourly rate in cents.
 *
 * Serves the coded default rather than throwing when the settings row does not
 * exist yet or the read fails - same defensive-catch pattern as
 * getPublishedTestimonials and getOverriddenMediaKeys, so a missing table never
 * breaks a page. Callers that are about to PRICE something should use
 * readPublishedRate() and check `isConfirmed` instead of this.
 */
export async function getHourlyRateCents(): Promise<number> {
  return (await readPublishedRate()).rate.cents;
}

/**
 * THE FUNCTION EVERY PUBLIC PAGE THAT STATES THE RATE CALLS.
 *
 * ⚠️ THAT SENTENCE HAS BEEN FALSE BEFORE. It originally read "THE ONE FUNCTION
 * EVERY PUBLIC PAGE CALLS", stated as fact while the function had zero call
 * sites outside admin - which is how the settings form came to tell Alex the
 * public site had picked up his new rate when nothing had (DEGRADED-002,
 * REVIEW-NOTE). It is true today only because
 * `tests/rate-wiring.test.ts` enumerates the rate-bearing routes and asserts
 * each one imports this and exports force-dynamic. ⛔ Do not restore this
 * header on the strength of reading it; the test is the claim, this is a
 * pointer to it.
 *
 * The rate Alex set, in every shape a page needs to print it. Any page that
 * states the rate - marketing copy, hero headline, JSON-LD price, meta
 * description, the booking confirmation email - awaits this and reads fields
 * off the result, and must not import a rate constant to render with, because a
 * constant is exactly how the public pages ended up promising one number while
 * the invoice engine billed another.
 *
 * A page that calls this MUST `export const dynamic = "force-dynamic"`.
 * DATABASE_URL is unreachable during the Docker build, so a statically
 * prerendered page would bake in the coded fallback and never move again -
 * which is the same bug, just quieter. Check the build's route table: every
 * rate-bearing route is an f, never an o or a filled circle.
 *
 * Displaying a degraded-mode rate is deliberate: a marketing page showing a
 * price beats a marketing page that 500s. Creating a priced ENGAGEMENT from one
 * is not - see readPublishedRate() and the new-engagement screen.
 */
export async function getPublishedRate(): Promise<PublishedRate> {
  return (await readPublishedRate()).rate;
}

/**
 * The most recent rate change, for the admin to show who set the current
 * number and when. Returns null before the first change is recorded, which is
 * the honest state for a rate still sitting at the coded baseline.
 */
export async function getLastRateChange(): Promise<SiteSettingChange | null> {
  try {
    return await readLastRateChange();
  } catch (err) {
    console.error("[getLastRateChange] failed", err);
    return null;
  }
}

/**
 * The same read WITHOUT the catch.
 *
 * readPublishedRate() has to tell "there is no history" apart from "I could not
 * read the history", and a function that answers null for both cannot. The
 * swallowing version above exists for the admin panel, where a missing line is
 * a cosmetic loss; this one exists for the gateway, where it is the difference
 * between a confirmed rate and an unverifiable one.
 */
async function readLastRateChange(): Promise<SiteSettingChange | null> {
  const [row] = await db
    .select()
    .from(siteSettingChanges)
    .where(eq(siteSettingChanges.settingKey, HOURLY_RATE_SETTING_KEY))
    .orderBy(desc(siteSettingChanges.effectiveAt))
    .limit(1);
  return row ?? null;
}
