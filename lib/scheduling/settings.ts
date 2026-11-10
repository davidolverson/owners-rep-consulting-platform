/**
 * Bookable consultation types and the scheduling policy around them.
 *
 * THE HONESTY RULE FROM lib/consulting-terms.ts APPLIES HERE WORD FOR WORD.
 * A booking page is a commercial surface: every duration, every price and every
 * cancellation window on it is a promise the moment it renders. So:
 *
 *  1. THE ONLY PRICE THIS FILE MAY QUOTE IS THE PUBLISHED HOURLY RATE, AND IT
 *     ARRIVES AS A PARAMETER. It used to come from DEFAULT_HOURLY_RATE_CENTS,
 *     which stopped being the published rate the moment Alex could change it
 *     from /admin/settings (DEGRADED-002). A booked hour is the LIVE rate
 *     applied to a service already published on /consulting/rates. It invents
 *     nothing, and it cannot go stale.
 *
 *  2. THERE IS NO FREE INTRODUCTORY CALL UNTIL ALEX SAYS THERE IS.
 *     Every scheduling tool on the internet ships one, which is exactly why it
 *     is tempting to add. Giving away the first thirty minutes is a commercial
 *     decision worth real money and he has not made it. `introCall` below is
 *     the gate: null renders NOTHING, and the day he says "yes, twenty minutes
 *     free", one object turns the whole flow on. Same pattern as
 *     consultingTerms - ship the structure, light it up on confirmation.
 *
 *  3. NO CANCELLATION PENALTY IS STATED, BECAUSE NONE IS AGREED.
 *     The page says a booking can be cancelled or moved from the link in the
 *     confirmation email, which is true of what is built here. It does not say
 *     "24 hours notice or you are billed", because nobody agreed to that.
 *
 * DURATIONS ARE NOT PRICES. Offering a 30-minute and a 2-hour slot is a
 * scheduling fact about the calendar, not a discount structure. Both bill at
 * the same published hourly rate, pro-rated to the quarter hour exactly as
 * /consulting/rates already says.
 */

import { BILLING_INCREMENT_DISPLAY } from "@/lib/consulting-terms";
import type { PublishedRate } from "@/lib/rate";

/**
 * The grid step. Every availability window is walked in 30-minute strides, so
 * every offered start is on :00 or :30 and the UNIQUE index on
 * (slot_date, start_minute) lines up with what the UI can actually produce.
 */
export const SLOT_INTERVAL_MINUTES = 30;

/**
 * How far ahead the public calendar opens. Three months is enough for a
 * planning conversation and short enough that Alex's availability rules do
 * not have to be right about February in November.
 */
export const BOOKING_HORIZON_DAYS = 90;

/**
 * Minimum notice. A slot starting inside this window is not offered, so nobody
 * books 8:00 AM at 7:52 AM and finds out by voicemail. Four hours, in minutes.
 */
export const MIN_NOTICE_MINUTES = 4 * 60;

/** Nothing is offered on a day with no availability rule. There is no default week. */
export const MAX_SLOTS_PER_DAY = Math.ceil((24 * 60) / SLOT_INTERVAL_MINUTES);

export type BookingKindSlug =
  | "consultation-30"
  | "consultation-60"
  | "consultation-120";

export type BookingKind = {
  slug: BookingKindSlug;
  label: string;
  durationMinutes: number;
  /** One line under the label on the picker. */
  summary: string;
  /** What this length of conversation is actually good for. */
  bestFor: string;
};

/**
 * Three lengths of the same conversation. The copy describes what fits in the
 * time - never how often each is chosen, which would be a track-record claim
 * about a practice that has not billed an hour yet (the rule enforced by the
 * regex sweep in tests/consulting.test.ts).
 */
export const bookingKinds: readonly BookingKind[] = [
  {
    slug: "consultation-30",
    label: "30 minutes",
    durationMinutes: 30,
    summary: "One question, answered.",
    bestFor:
      "A single decision in front of you: one bid to sanity-check, one change order to read, one call on whether a scope is worth it.",
  },
  {
    slug: "consultation-60",
    label: "1 hour",
    durationMinutes: 60,
    summary: "A full set of bids, or a walk through the plan.",
    bestFor:
      "Enough room to level competing bids line by line, or to go through a schedule and mark where it is going to slip.",
  },
  {
    slug: "consultation-120",
    label: "2 hours",
    durationMinutes: 120,
    summary: "A site walk, or a project start to finish.",
    bestFor:
      "Walking the actual house, or taking a whole project from drawings to punch list and writing down what to watch.",
  },
] as const;

export const DEFAULT_BOOKING_KIND: BookingKindSlug = "consultation-60";

export function bookingKind(slug: string): BookingKind | null {
  return bookingKinds.find((k) => k.slug === slug) ?? null;
}

export function isBookingKindSlug(value: unknown): value is BookingKindSlug {
  return (
    typeof value === "string" && bookingKinds.some((k) => k.slug === value)
  );
}

// ---- Confirm-required gates ------------------------------------------------

export type IntroCall = {
  /** Minutes. Must also be a multiple of SLOT_INTERVAL_MINUTES to be bookable. */
  durationMinutes: number;
  label: string;
  /** The exact sentence that will render. Alex's words, not ours. */
  blurb: string;
};

/**
 * TODO(alex): a no-charge introductory call, if he wants one.
 *
 * NULL TODAY AND IT MUST STAY NULL UNTIL HE SAYS OTHERWISE. Filling this in is
 * giving away billable time; it is not a copy decision and it is not ours to
 * make. While null, every booking surface reads as paid time at the published
 * rate, which is the truth.
 */
export const introCall: IntroCall | null = null;

/**
 * TODO(alex): notice required to cancel or move without being billed.
 * Null renders the truthful version instead: cancel or move from your
 * confirmation link, no penalty stated because none is agreed.
 */
export const cancellationNoticeHours: number | null = null;

// ---- Sentences derived from the above --------------------------------------

/**
 * Always true: booked time bills at the published rate, to the quarter hour.
 *
 * ⚠️ THIS SENTENCE GOES IN THE CONFIRMATION EMAIL AS WELL AS ON THE PAGE, so it
 * takes the rate rather than reading one. An email is the worst surface to be
 * stale on: the page corrects itself on the next request, and the email is a
 * priced promise sitting in a client's inbox forever.
 *
 * It used to state the rate twice, once from RATE_DISPLAY and once from
 * formatCents(DEFAULT_HOURLY_RATE_CENTS) - two constants that happened to agree.
 * Now both halves read the same field of the same reading, so they cannot
 * disagree with each other or with the invoice.
 */
export function billingSentence(rate: PublishedRate): string {
  return `Booked time bills at ${rate.display} an hour, to the nearest ${BILLING_INCREMENT_DISPLAY} of an hour, on the invoice that follows. ${rate.display} an hour is the flat rate - there is no separate booking fee and no percentage of your budget.`;
}

/**
 * The cancellation line. Gated: with no agreed notice period this states what
 * the software actually does and stops, rather than inventing a policy.
 */
export function cancellationSentence(): string {
  if (cancellationNoticeHours === null) {
    return "Need to move it or cancel? Use the link in your confirmation email. It works right up until the appointment starts.";
  }
  return `Cancel or move from the link in your confirmation email. ${cancellationNoticeHours} hours' notice is asked for.`;
}
