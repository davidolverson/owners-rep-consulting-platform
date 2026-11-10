/**
 * Building a consent record, as one indivisible act.
 *
 * The three columns - `consentAt`, `consentPhone`, `consentDisclosureVersion` -
 * are meaningless apart. A timestamp with no number names nobody; a number with
 * no disclosure version cannot say what was agreed to. Before this helper, the
 * pair was assembled inline at four separate call sites, each spelling out
 * `consented ? new Date() : null` by hand. Adding a third field to that pattern
 * means editing four places correctly, and the failure mode of missing one is a
 * row that looks consented and cannot be proved.
 *
 * So the shape is built in exactly one place. A caller cannot set two of three,
 * because a caller never sees the individual fields at all.
 *
 * The database enforces the same rule independently (`*_consent_needs_disclosure`
 * and `*_consent_needs_phone` CHECK constraints, migration 0011). Two
 * mechanisms for one invariant is deliberate: this one makes the right thing
 * easy, and the constraint makes the wrong thing impossible - including from a
 * migration, a backfill script, or a psql session that never touches this file.
 */

import { CURRENT_DISCLOSURE_VERSION } from "./disclosures";

export type ConsentColumns = {
  consentAt: Date | null;
  consentPhone: string | null;
  consentDisclosureVersion: string | null;
};

/**
 * @param ticked   Did the person actually tick the box this submission?
 * @param phone    The number that was on screen when they ticked it.
 *
 * The timestamp is generated HERE, server-side, on every call. A browser clock
 * is not evidence, so nothing accepts a caller-supplied time - not even as an
 * optional override, because an optional override is a required one as soon as
 * somebody writes a test fixture that uses it.
 */
export function consentColumns(ticked: boolean, phone: string): ConsentColumns {
  if (!ticked || !phone.trim()) {
    return {
      consentAt: null,
      consentPhone: null,
      consentDisclosureVersion: null,
    };
  }
  return {
    consentAt: new Date(),
    consentPhone: phone,
    // The version the person was actually shown. This is correct only because
    // components/leads/phone-consent.tsx renders the same registry entry - if
    // that component ever displays wording from anywhere else, this becomes a
    // lie, which is why that component has no literal text left in it.
    consentDisclosureVersion: CURRENT_DISCLOSURE_VERSION,
  };
}

/**
 * Carrying an EXISTING consent record forward unchanged.
 *
 * Used when a record is edited and the number has not moved: the original
 * consent stands, with its original timestamp and its original disclosure
 * version. Re-stamping `consentAt` on every save would silently relabel old
 * consent as fresh - the row would claim the person agreed today, under today's
 * wording, to something they agreed to months ago under different words.
 */
export function preserveConsent(existing: ConsentColumns): ConsentColumns {
  return {
    consentAt: existing.consentAt,
    consentPhone: existing.consentPhone,
    consentDisclosureVersion: existing.consentDisclosureVersion,
  };
}

// ---------------------------------------------------------------------------
// Append-only history (CONSENT-001)
// ---------------------------------------------------------------------------

import { db } from "@/lib/db";
import { consentEvents } from "@/lib/db/schema/consent";

export type ConsentSubjectType = "client" | "lead" | "booking";
export type ConsentAction = "given" | "withdrawn" | "carried_forward";

/** Minimal executor so this works inside a transaction or on the pool. */
type Inserter = Pick<typeof db, "insert">;

/**
 * Appends one consent transition to the immutable history.
 *
 * NEVER THROWS INTO THE CALLER'S PATH ON A LOGGING FAILURE... except it does,
 * and deliberately, when it is called inside a transaction: if the evidence
 * cannot be written, the consent state change must not be committed either.
 * Half-recorded consent is the thing this table exists to prevent. Callers that
 * genuinely cannot fail (a public form already committed) pass the pool and
 * handle it themselves.
 *
 * The denormalised columns on the subject row remain the CURRENT state and may
 * still go back to NULL on a revocation. This is the record of how it got
 * there.
 */
export async function recordConsentEvent(
  exec: Inserter,
  input: {
    subjectType: ConsentSubjectType;
    subjectId: string;
    action: ConsentAction;
    columns: ConsentColumns;
    actor: string;
    note?: string;
    /** For `withdrawn`, the number consent USED to be against. */
    phoneOverride?: string | null;
  },
): Promise<void> {
  await exec.insert(consentEvents).values({
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    action: input.action,
    // A withdrawal names the number it applied to; the columns are already null.
    phone: input.phoneOverride ?? input.columns.consentPhone,
    consentAt: input.action === "withdrawn" ? null : input.columns.consentAt,
    disclosureVersion:
      input.action === "withdrawn" ? null : input.columns.consentDisclosureVersion,
    actor: input.actor,
    note: input.note ?? null,
  });
}

/**
 * Which transition just happened, from the before/after pair.
 *
 * Returning null means "nothing about consent changed", and the caller writes
 * no event - an admin fixing a spelling on an unrelated field should not
 * generate consent history noise.
 */
export function consentTransition(
  before: ConsentColumns | null | undefined,
  after: ConsentColumns,
): ConsentAction | null {
  const had = Boolean(before?.consentAt);
  const has = Boolean(after.consentAt);
  if (!had && !has) return null;
  if (!had && has) return "given";
  if (had && !has) return "withdrawn";
  // Both set: a re-consent on a new number is a fresh `given`; an unchanged
  // record carried through an edit is `carried_forward`.
  const sameStamp = before?.consentAt?.getTime() === after.consentAt?.getTime();
  const samePhone = before?.consentPhone === after.consentPhone;
  return sameStamp && samePhone ? "carried_forward" : "given";
}
