/**
 * The TCPA disclosure register.
 *
 * WHY THIS FILE EXISTS AT ALL
 * 47 CFR § 64.1200(f)(9) defines prior express written consent as an agreement
 * "bearing the signature of the person called that clearly authorizes the seller
 * to deliver ... advertisements or telemarketing messages using an automatic
 * telephone dialing system or an artificial or prerecorded voice", and
 * (f)(9)(i) requires that agreement to disclose two specific things to the
 * signatory.
 *
 * So consent is agreement to a SPECIFIC DISCLOSURE. Proving consent means
 * proving WHAT THE PERSON WAS SHOWN - not that a boolean was true. Before this
 * file the disclosure was a JSX literal inside components/leads/phone-consent.tsx.
 * Editing that string - a typo fix, a rewording, adding a word - silently
 * changed what every prior consent record meant, with nothing recording that it
 * had happened and no way to reconstruct the old text. The evidence was one
 * commit away from being worthless at any moment, and the moment you would
 * discover it is the moment somebody disputes a message.
 *
 * HOW THIS FIXES IT
 * Every version is a frozen entry below, identified by a version key that is
 * stored on the consent record. Versions are APPEND-ONLY: to change the
 * wording, add a new entry and point `CURRENT_DISCLOSURE_VERSION` at it. Never
 * edit `body` on an existing entry - a test enforces this by pinning the SHA-256
 * of every historical body, so an edit fails CI rather than quietly rewriting
 * history.
 *
 * The hash is not decoration. It is the thing that makes "we did not change it"
 * checkable by someone who does not trust us, which is the only kind of
 * checkable that matters in evidence.
 */

import { createHash } from "node:crypto";

export type DisclosureVersion = {
  /** Stored on the consent record. Date-ordered, with a suffix for same-day revisions. */
  version: string;
  /** The exact words shown to the person. `{entity}` is the only substitution. */
  body: string;
  /** SHA-256 of `body`, pinned by test. Proves the text never moved. */
  sha256: string;
  /** When this wording went live. Informational; the stored version is authoritative. */
  effectiveFrom: string;
  /** Why this version exists. Written for whoever reads this during a dispute. */
  note: string;
};

/** The one substitution the body accepts. Kept explicit so a body cannot smuggle in arbitrary interpolation. */
export function renderDisclosure(body: string, entity: string): string {
  return body.split("{entity}").join(entity);
}

export function hashDisclosure(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

/**
 * APPEND ONLY. Never edit a `body` or a `sha256` in this array.
 *
 * v1 is the text that was live on 2026-08-11, transcribed exactly from the JSX
 * it previously lived in - character for character, including "dialling" with
 * two Ls. It is recorded as it WAS, not as it should have been: this register
 * is evidence of what people were actually shown, and correcting a spelling
 * here would be falsifying that.
 */
export const DISCLOSURE_VERSIONS: readonly DisclosureVersion[] = [
  {
    version: "2026-08-11.v1",
    body:
      "Yes, {entity} may call and text me at this number, including by " +
      "automated dialling system or prerecorded message. Consent is not a " +
      "condition of any purchase or service. Message and data rates may apply. " +
      "Message frequency varies. Reply STOP to stop.",
    sha256: "485667a1bb940bb4c3c12985e0efac945f17f728941f301df01c47503b400a4f",
    effectiveFrom: "2026-08-11T00:00:00.000Z",
    note:
      "The wording live before versioning existed, captured verbatim so that " +
      "any consent taken under it can still be proved. Satisfies both " +
      "§ 64.1200(f)(9)(i) disclosures: it authorises ATDS/prerecorded contact, " +
      "and it states that consent is not a condition of purchase or service.",
  },
] as const;

export const CURRENT_DISCLOSURE_VERSION = "2026-08-11.v1";

const BY_VERSION = new Map(DISCLOSURE_VERSIONS.map((d) => [d.version, d]));

/**
 * Returns undefined for an unknown version rather than throwing or falling back
 * to the current one. A consent record naming a version we cannot produce is
 * unprovable, and the eligibility rules treat it as such - quietly substituting
 * today's wording would manufacture evidence for an agreement nobody saw.
 */
export function getDisclosure(version: string): DisclosureVersion | undefined {
  return BY_VERSION.get(version);
}

export function currentDisclosure(): DisclosureVersion {
  const d = BY_VERSION.get(CURRENT_DISCLOSURE_VERSION);
  if (!d) {
    // Unreachable via the type system, but this is the one failure that must
    // never degrade gracefully: a build that cannot resolve its own current
    // disclosure must not collect consent.
    throw new Error(
      `CURRENT_DISCLOSURE_VERSION "${CURRENT_DISCLOSURE_VERSION}" is not in DISCLOSURE_VERSIONS`,
    );
  }
  return d;
}

/**
 * Words that a revocation request may use. 47 CFR § 64.1200(a)(10) requires
 * these to be honoured AUTOMATICALLY.
 *
 * THIS LIST IS A FLOOR, NOT A DEFINITION. The rule is that a called party may
 * revoke "using any reasonable method to clearly express a desire not to
 * receive further calls or text messages". Treating this array as the set of
 * valid revocations would be non-compliant, which is exactly why
 * `revocationMethod` on a suppression is free text and not an enum of these
 * words: a revocation that arrives by email, by voice, or in a sentence that
 * uses none of them is still a revocation and must be recordable.
 */
export const AUTOMATIC_REVOCATION_KEYWORDS = [
  "stop",
  "quit",
  "end",
  "revoke",
  "opt out",
  "cancel",
  "unsubscribe",
] as const;

/**
 * True when an inbound message contains a keyword the regulation requires to be
 * honoured automatically. A false result means "not automatic", NOT "not a
 * revocation" - see the note above. Nothing may use this to REJECT a
 * revocation.
 *
 * Matching is word-bounded, not substring: "my stopwatch broke" and "endless
 * questions" are not opt-outs, and suppressing those numbers would be its own
 * defect.
 */
export function containsAutomaticRevocationKeyword(message: string): boolean {
  const normalised = message.toLowerCase().replace(/[^a-z\s]/g, " ");
  const padded = ` ${normalised.split(/\s+/).filter(Boolean).join(" ")} `;
  return AUTOMATIC_REVOCATION_KEYWORDS.some((kw) => padded.includes(` ${kw} `));
}

/**
 * The outer limit in § 64.1200(a)(10): a revocation "must be honored within a
 * reasonable time not to exceed ten business days from receipt".
 *
 * Recorded so the number is not folklore. It is NOT a processing target - this
 * system suppresses on write, and the constant exists to measure against, not
 * to schedule work up to.
 */
export const REVOCATION_HONOUR_DEADLINE_BUSINESS_DAYS = 10;
