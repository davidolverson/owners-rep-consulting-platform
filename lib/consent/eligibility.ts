/**
 * May we send to this number, and can we prove why?
 *
 * ONE FUNCTION, ONE ANSWER. Every outbound path goes through
 * `evaluateSendEligibility`. Not "most" - the value of a chokepoint is entirely
 * in there being no way around it, and the previous shape of this code
 * (`hasPhoneConsent()` returning a bare boolean) had four call sites reading it
 * correctly and no mechanism preventing a fifth from reading `consentAt`
 * directly.
 *
 * WHY IT RETURNS EVIDENCE AND NOT A BOOLEAN
 * A boolean tells you what to do and nothing about why, so nothing downstream
 * can log it, and a year later "we had consent" is an assertion rather than a
 * record. The allow result carries the disclosure version, the consent
 * timestamp, and the number consented for - everything needed to answer a
 * complaint - and the deny results carry the specific reason, so an operator
 * looking at a lead can be told "the number was edited after consent" instead
 * of a shrug.
 *
 * Sources: 47 CFR § 64.1200(f)(9), (f)(9)(i), (a)(10), retrieved from eCFR
 * 2026-08-11 (REVIEW-NOTE §1).
 */

import { getDisclosure } from "./disclosures";

/**
 * What kind of message is being sent.
 *
 * `promotional` is anything advertising or telemarketing - the category
 * § 64.1200 is about.
 *
 * `operational` is transactional: "your invoice is ready", "your appointment is
 * confirmed". The distinction is real and it is why this parameter exists at
 * all. But note what it does NOT do below: it does not unlock a suppressed
 * number. This project's conservative rule (REVIEW-NOTE
 * §1.2) is that a revocation suppresses all non-exempt automated messaging to
 * that number, and narrowing that requires primary authority nobody has yet
 * retrieved. Someone who said "stop texting me" did not mean "stop texting me
 * except about money".
 */
export type MessageKind = "promotional" | "operational";

export type ConsentRecord = {
  /** The number we would send to now. */
  phone: string;
  consentAt: Date | null;
  consentPhone: string | null;
  consentDisclosureVersion: string | null;
};

/** A live suppression for this number, or null. Caller looks it up; this stays pure. */
export type SuppressionRecord = {
  revokedAt: Date;
  revocationMethod: string;
  supersededByConsentAt: Date | null;
} | null;

export type SendDecision =
  | {
      allowed: true;
      channel: "automated";
      /** Everything needed to answer "on what basis did you send this?" */
      evidence: {
        consentAt: Date;
        consentPhone: string;
        disclosureVersion: string;
        disclosureSha256: string;
      };
    }
  | {
      allowed: false;
      /** Machine-readable. Stable strings - operator UI and logs both key off these. */
      reason:
        | "suppressed"
        | "no_consent"
        | "phone_changed_since_consent"
        | "disclosure_unresolvable";
      /** Written to be shown to an operator verbatim. */
      explanation: string;
      /**
       * True when a HUMAN may still dial the number manually. A number with no
       * consent was never promised anything, so a person may return the call -
       * that is not an ATDS call and is not what the rule reaches. A number
       * that was REVOKED is different: they asked us to stop.
       */
      manualCallPermitted: boolean;
    };

/** Digits only. "(555) 555-0100" and "555-555-0100" are the same number. */
export function normalisePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function evaluateSendEligibility(
  record: ConsentRecord,
  suppression: SuppressionRecord,
  kind: MessageKind,
): SendDecision {
  /**
   * SUPPRESSION IS CHECKED FIRST, AND BEFORE THE MESSAGE KIND.
   *
   * Order matters here in a way that is easy to get wrong: if consent were
   * evaluated first and suppression second, then a bug in the consent branch
   * that returned early would skip suppression entirely. Deny-first ordering
   * means the failure mode of any future edit is a message not sent, rather
   * than a message sent to somebody who revoked.
   */
  /**
   * A supersession only counts if it is NEWER than the revocation it lifts.
   *
   * Reading `supersededByConsentAt !== null` as "cleared" trusts a timestamp
   * without ever comparing it to `revokedAt`, so consent given BEFORE the
   * revocation would lift the revocation - which is precisely backwards.
   * § 64.1200(a)(10) makes revocation definitive; only a new affirmative act
   * undoes it.
   *
   * The database enforces the same rule for writers that never import this
   * module - a backfill script, a psql session, a seed fixture - via
   * `phone_suppressions_reconsent_after_revocation` (hand-written in migration
   * 0011). That constraint permits a TIE (`>=`); this check does not (`>`),
   * because consent recorded in the same instant as the revocation cannot be a
   * response to it. Deliberately the stricter of the two: the application
   * refusing to send is the safe direction of disagreement, and a tie row can
   * still be stored and audited rather than silently rejected at write time.
   */
  const supersededByFreshConsent =
    suppression !== null &&
    suppression.supersededByConsentAt !== null &&
    suppression.supersededByConsentAt.getTime() > suppression.revokedAt.getTime();

  if (suppression && !supersededByFreshConsent) {
    return {
      allowed: false,
      reason: "suppressed",
      explanation:
        `This number was revoked on ${suppression.revokedAt.toISOString()} ` +
        `(${suppression.revocationMethod}). Revocation is definitive under ` +
        `47 CFR 64.1200(a)(10); no automated ${kind} message may be sent. ` +
        `Only fresh, affirmative consent lifts this.`,
      manualCallPermitted: false,
    };
  }

  if (!record.consentAt || !record.consentPhone) {
    return {
      allowed: false,
      reason: "no_consent",
      explanation:
        "No consent record. The number is CALL ONLY - a person may return the " +
        "call, but it must never be texted or autodialled.",
      manualCallPermitted: true,
    };
  }

  /**
   * Consent attaches to the NUMBER, not the person. If the number was edited
   * after the tick, the stored consent names a number nobody agreed to. This
   * check predates the disclosure work and is preserved exactly, except that it
   * now compares normalised digits: reformatting "5555550100" as
   * "(555) 555-0100" is not a change of number and must not read as one.
   */
  if (normalisePhone(record.consentPhone) !== normalisePhone(record.phone)) {
    return {
      allowed: false,
      reason: "phone_changed_since_consent",
      explanation:
        "The number changed after consent was given. Consent attaches to the " +
        "number, so it does not carry across to the new one. CALL ONLY until " +
        "consent is given again for this number.",
      manualCallPermitted: true,
    };
  }

  /**
   * THE STRICT ONE, AND IT IS DELIBERATE.
   *
   * A consent record naming a disclosure we cannot produce is not provable
   * consent: we would be unable to say what the person agreed to. The tempting
   * alternative - fall back to the current wording - manufactures evidence for
   * an agreement nobody saw, which is worse than not sending. So this denies.
   *
   * In practice this fires only if a version key is written that
   * lib/consent/disclosures.ts does not contain, which the CHECK constraint and
   * the append-only test between them make hard. It exists because "hard" is
   * not "impossible", and the consequence of the impossible case must be a
   * withheld message rather than an unprovable one.
   */
  const disclosure = record.consentDisclosureVersion
    ? getDisclosure(record.consentDisclosureVersion)
    : undefined;

  if (!disclosure) {
    return {
      allowed: false,
      reason: "disclosure_unresolvable",
      explanation: record.consentDisclosureVersion
        ? `Consent cites disclosure version "${record.consentDisclosureVersion}", ` +
          "which is not in the register. What this person agreed to cannot be " +
          "produced, so the consent cannot be relied on."
        : "Consent was recorded without a disclosure version, so what this " +
          "person was shown cannot be established. Predates disclosure " +
          "versioning, or was written by a path that bypasses it.",
      manualCallPermitted: true,
    };
  }

  return {
    allowed: true,
    channel: "automated",
    evidence: {
      consentAt: record.consentAt,
      consentPhone: record.consentPhone,
      disclosureVersion: disclosure.version,
      disclosureSha256: disclosure.sha256,
    },
  };
}

/**
 * Convenience for UI that only needs the badge. Kept as a thin wrapper over the
 * full evaluation rather than a second implementation, because two functions
 * answering the same question is how they come to disagree.
 */
export function mayAutodialOrText(
  record: ConsentRecord,
  suppression: SuppressionRecord,
): boolean {
  return evaluateSendEligibility(record, suppression, "promotional").allowed;
}
