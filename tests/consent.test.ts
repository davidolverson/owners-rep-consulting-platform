import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  AUTOMATIC_REVOCATION_KEYWORDS,
  CURRENT_DISCLOSURE_VERSION,
  containsAutomaticRevocationKeyword,
  currentDisclosure,
  DISCLOSURE_VERSIONS,
  getDisclosure,
  hashDisclosure,
  renderDisclosure,
  REVOCATION_HONOUR_DEADLINE_BUSINESS_DAYS,
} from "@/lib/consent/disclosures";
import {
  evaluateSendEligibility,
  mayAutodialOrText,
  normalisePhone,
  type ConsentRecord,
  type SuppressionRecord,
} from "@/lib/consent/eligibility";
import { consentColumns, preserveConsent } from "@/lib/consent/record";

/**
 * THE DISCLOSURE REGISTER IS APPEND-ONLY, AND THIS IS WHAT ENFORCES IT.
 *
 * 47 CFR 64.1200(f)(9)(i) makes consent an agreement to a SPECIFIC disclosure.
 * A stored consent record names a version; if the words behind that version can
 * be edited, the record silently comes to mean something the person never
 * agreed to, and nothing anywhere reports it.
 *
 * The pinned hashes are the mechanism. Editing a `body` changes its SHA-256 and
 * fails here, which converts "please do not edit this" from a comment anyone can
 * ignore into a build failure nobody can.
 */
describe("the TCPA disclosure register", () => {
  it("has not had a historical body edited", () => {
    for (const d of DISCLOSURE_VERSIONS) {
      expect(
        hashDisclosure(d.body),
        `disclosure "${d.version}" has been EDITED. Its body no longer hashes to ` +
          `the pinned value, so every consent record citing it now names words ` +
          `that no longer exist. Do not update the hash - add a NEW version and ` +
          `move CURRENT_DISCLOSURE_VERSION.`,
      ).toBe(d.sha256);
    }
  });

  it("resolves the version it says is current", () => {
    expect(currentDisclosure().version).toBe(CURRENT_DISCLOSURE_VERSION);
  });

  it("uses distinct version keys", () => {
    const keys = DISCLOSURE_VERSIONS.map((d) => d.version);
    expect(new Set(keys).size, "two disclosures share a version key").toBe(
      keys.length,
    );
  });

  /**
   * Both disclosures required by 64.1200(f)(9)(i). Asserted on EVERY version,
   * not just the current one: a version that cannot satisfy the rule is not
   * usable evidence, and adding a new one is exactly when this is easy to get
   * wrong.
   */
  it("makes both statutory disclosures, in every version", () => {
    for (const d of DISCLOSURE_VERSIONS) {
      const body = d.body.toLowerCase();
      expect(
        /automated dialling|automatic telephone dialing|autodial|prerecorded/.test(
          body,
        ),
        `${d.version} does not authorise ATDS/prerecorded contact`,
      ).toBe(true);
      expect(
        /not a condition of any (purchase|sale)|not required to (sign|agree)/.test(
          body,
        ),
        `${d.version} does not state that consent is not a condition of purchase`,
      ).toBe(true);
    }
  });

  /**
   * THE REGISTER IS ONLY TRUE IF THE COMPONENT RENDERS IT.
   *
   * A version key recorded against wording the person never saw is worse than
   * no version key, because it looks like evidence. The disclosure text lived as
   * a JSX literal until 2026-08-11; this asserts it did not come back.
   */
  it("is the only source of the words on screen", () => {
    const path = join(process.cwd(), "components", "leads", "phone-consent.tsx");
    const source = readFileSync(path, "utf8");

    // Prove the right file was opened before asserting anything is absent -
    // "the string is not here" is what a wrong path satisfies for free.
    expect(source, "opened a file that is not the consent control").toContain(
      "export function PhoneConsent",
    );
    expect(
      source,
      "the consent control no longer renders the disclosure register",
    ).toContain("currentDisclosure()");

    // The give-away fragment of the v1 wording, which must exist ONLY in the
    // register now.
    const strippedComments = source
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(
      /may call and text me at this number/.test(strippedComments),
      "the disclosure text is hard-coded in the component again; editing it " +
        "there would silently change what every stored consent record means",
    ).toBe(false);
  });

  it("substitutes the entity and nothing else", () => {
    const rendered = renderDisclosure(currentDisclosure().body, "Acme Co");
    expect(rendered).toContain("Acme Co");
    expect(rendered).not.toContain("{entity}");
  });

  it("returns undefined for an unknown version rather than falling back", () => {
    // A silent fallback to today's wording would manufacture evidence for an
    // agreement nobody saw.
    expect(getDisclosure("1999-01-01.v9")).toBeUndefined();
  });
});

/**
 * 64.1200(a)(10) requires these words to be honoured AUTOMATICALLY. They are a
 * FLOOR: the rule is "any reasonable method to clearly express a desire not to
 * receive further calls or text messages". Nothing may use this list to reject
 * a revocation that did not use one of them.
 */
describe("revocation keywords", () => {
  it("recognises every word the regulation names", () => {
    for (const kw of AUTOMATIC_REVOCATION_KEYWORDS) {
      expect(
        containsAutomaticRevocationKeyword(kw.toUpperCase()),
        `"${kw}" is named in 64.1200(a)(10) and must be honoured automatically`,
      ).toBe(true);
    }
  });

  it("recognises a keyword inside a sentence, and around punctuation", () => {
    expect(containsAutomaticRevocationKeyword("STOP.")).toBe(true);
    expect(containsAutomaticRevocationKeyword("please cancel these")).toBe(true);
    expect(containsAutomaticRevocationKeyword("I want to opt out")).toBe(true);
  });

  it("does not fire on a word that merely contains a keyword", () => {
    // "stopwatch" and "cancellation" are not revocations. Substring matching
    // here would suppress numbers nobody asked to suppress.
    expect(containsAutomaticRevocationKeyword("my stopwatch broke")).toBe(false);
    expect(containsAutomaticRevocationKeyword("endless questions")).toBe(false);
  });

  it("records the statutory deadline as ten business days", () => {
    expect(REVOCATION_HONOUR_DEADLINE_BUSINESS_DAYS).toBe(10);
  });
});

describe("consent columns are built as one record", () => {
  it("sets all three together when the box is ticked", () => {
    const c = consentColumns(true, "555-555-0100");
    expect(c.consentAt).toBeInstanceOf(Date);
    expect(c.consentPhone).toBe("555-555-0100");
    expect(c.consentDisclosureVersion).toBe(CURRENT_DISCLOSURE_VERSION);
  });

  it("sets none of the three when the box is not ticked", () => {
    for (const c of [consentColumns(false, "555-555-0100"), consentColumns(true, "  ")]) {
      expect(c.consentAt).toBeNull();
      expect(c.consentPhone).toBeNull();
      expect(c.consentDisclosureVersion).toBeNull();
    }
  });

  /**
   * Carrying consent forward must carry its ORIGINAL version. Re-stamping would
   * claim the person agreed under today's wording to something they agreed to
   * under different words - which is the failure the whole register exists to
   * make impossible.
   */
  it("preserves the original version and timestamp when carried forward", () => {
    const original = {
      consentAt: new Date("2024-01-15T10:00:00Z"),
      consentPhone: "5555550100",
      consentDisclosureVersion: "some-older-version",
    };
    expect(preserveConsent(original)).toEqual(original);
  });
});

describe("send eligibility", () => {
  const consented: ConsentRecord = {
    phone: "555-555-0100",
    consentAt: new Date("2026-08-11T12:00:00Z"),
    consentPhone: "555-555-0100",
    consentDisclosureVersion: CURRENT_DISCLOSURE_VERSION,
  };
  const noSuppression: SuppressionRecord = null;

  it("allows an automated message on a clean record, and says why", () => {
    const d = evaluateSendEligibility(consented, noSuppression, "promotional");
    expect(d.allowed).toBe(true);
    if (!d.allowed) return;
    // The evidence is the point. A bare boolean cannot answer a complaint.
    expect(d.evidence.disclosureVersion).toBe(CURRENT_DISCLOSURE_VERSION);
    expect(d.evidence.disclosureSha256).toBe(currentDisclosure().sha256);
    expect(d.evidence.consentAt).toEqual(consented.consentAt);
  });

  it("blocks when there is no consent, but a human may still call", () => {
    const d = evaluateSendEligibility(
      { ...consented, consentAt: null, consentPhone: null, consentDisclosureVersion: null },
      noSuppression,
      "promotional",
    );
    expect(d.allowed).toBe(false);
    if (d.allowed) return;
    expect(d.reason).toBe("no_consent");
    expect(d.manualCallPermitted).toBe(true);
  });

  it("blocks when the number changed after consent", () => {
    const d = evaluateSendEligibility(
      { ...consented, phone: "555-555-0999" },
      noSuppression,
      "promotional",
    );
    expect(d.allowed).toBe(false);
    if (d.allowed) return;
    expect(d.reason).toBe("phone_changed_since_consent");
  });

  it("treats differently formatted spellings of one number as the same number", () => {
    const d = evaluateSendEligibility(
      { ...consented, phone: "(555) 555-0100", consentPhone: "555-555-0100" },
      noSuppression,
      "promotional",
    );
    expect(
      d.allowed,
      "punctuation differences must not read as a changed number",
    ).toBe(true);
  });

  it("blocks when the cited disclosure cannot be produced", () => {
    const d = evaluateSendEligibility(
      { ...consented, consentDisclosureVersion: "a-version-that-was-deleted" },
      noSuppression,
      "promotional",
    );
    expect(d.allowed).toBe(false);
    if (d.allowed) return;
    expect(d.reason).toBe("disclosure_unresolvable");
  });

  it("blocks when consent predates versioning and has no disclosure at all", () => {
    const d = evaluateSendEligibility(
      { ...consented, consentDisclosureVersion: null },
      noSuppression,
      "promotional",
    );
    expect(d.allowed).toBe(false);
    if (d.allowed) return;
    expect(d.reason).toBe("disclosure_unresolvable");
  });

  describe("suppression", () => {
    const suppressed: SuppressionRecord = {
      revokedAt: new Date("2026-08-12T09:00:00Z"),
      revocationMethod: "STOP",
      supersededByConsentAt: null,
    };

    it("beats a perfectly valid consent record", () => {
      const d = evaluateSendEligibility(consented, suppressed, "promotional");
      expect(d.allowed).toBe(false);
      if (d.allowed) return;
      expect(d.reason).toBe("suppressed");
    });

    /**
     * THE ONE THAT MATTERS MOST.
     *
     * Someone who says "stop texting me" has not said "stop texting me except
     * about money". The conservative rule (REVIEW-NOTE
     * section 1.2) is that a revocation suppresses all non-exempt automated
     * messaging, and narrowing it needs primary authority nobody has retrieved.
     */
    it("blocks OPERATIONAL messages too, not only promotional ones", () => {
      const d = evaluateSendEligibility(consented, suppressed, "operational");
      expect(
        d.allowed,
        "a revoked number was texted because the message was called operational",
      ).toBe(false);
      if (d.allowed) return;
      expect(d.reason).toBe("suppressed");
    });

    it("forbids even a manual call to a revoked number", () => {
      const d = evaluateSendEligibility(consented, suppressed, "promotional");
      expect(d.allowed).toBe(false);
      if (d.allowed) return;
      // Unlike no_consent: they did not merely fail to opt in, they asked us to
      // stop.
      expect(d.manualCallPermitted).toBe(false);
    });

    it("lifts only when re-consent supersedes it", () => {
      const d = evaluateSendEligibility(
        consented,
        { ...suppressed, supersededByConsentAt: new Date("2026-08-20T09:00:00Z") },
        "promotional",
      );
      expect(d.allowed).toBe(true);
    });

    /**
     * The bypass this pair closes.
     *
     * The lift used to be `supersededByConsentAt === null`, which trusts the
     * column's presence and never compares it to `revokedAt`. Consent given
     * BEFORE the revocation would therefore lift the revocation - backwards,
     * and reachable without anyone writing a line of malicious code: a
     * backfill reading `leads.consent_at`, an operator correcting a row, or a
     * migration attributing historic consent all produce exactly this row.
     *
     * `phone_suppressions_reconsent_is_newer` (migration 0013) blocks the same
     * shape in the database, for the writers that never import this module.
     */
    it("does NOT lift when the superseding consent PREDATES the revocation", () => {
      const d = evaluateSendEligibility(
        consented,
        {
          ...suppressed,
          // Revoked 2026-08-12; this consent is from three days earlier.
          supersededByConsentAt: new Date("2026-08-09T09:00:00Z"),
        },
        "promotional",
      );
      expect(
        d.allowed,
        "consent given BEFORE the revocation lifted it - a revoked number is textable again",
      ).toBe(false);
      if (d.allowed) return;
      expect(d.reason).toBe("suppressed");
      expect(d.manualCallPermitted).toBe(false);
    });

    it("does NOT lift on a tie, because same-instant consent cannot be a response", () => {
      const d = evaluateSendEligibility(
        consented,
        { ...suppressed, supersededByConsentAt: new Date("2026-08-12T09:00:00Z") },
        "promotional",
      );
      expect(d.allowed).toBe(false);
      if (d.allowed) return;
      expect(d.reason).toBe("suppressed");
    });

    it("still blocks an operational message on a bad supersession", () => {
      // The kind parameter must not become a second way past a suppression
      // that only looked lifted.
      const d = evaluateSendEligibility(
        consented,
        { ...suppressed, supersededByConsentAt: new Date("2026-08-09T09:00:00Z") },
        "operational",
      );
      expect(d.allowed).toBe(false);
    });

    it("is checked before consent, so a bug in the consent branch cannot leak", () => {
      // No consent AND suppressed: the answer must be the stricter one, since
      // "no_consent" would tell an operator a manual call is fine.
      const d = evaluateSendEligibility(
        { ...consented, consentAt: null, consentPhone: null, consentDisclosureVersion: null },
        suppressed,
        "promotional",
      );
      expect(d.allowed).toBe(false);
      if (d.allowed) return;
      expect(d.reason).toBe("suppressed");
      expect(d.manualCallPermitted).toBe(false);
    });
  });

  it("agrees with the badge helper on every case", () => {
    // Two functions answering one question is how they come to disagree, so the
    // helper is asserted to be the same evaluation rather than a second one.
    const cases: [ConsentRecord, SuppressionRecord][] = [
      [consented, null],
      [{ ...consented, consentAt: null, consentPhone: null, consentDisclosureVersion: null }, null],
      [consented, { revokedAt: new Date(), revocationMethod: "x", supersededByConsentAt: null }],
    ];
    for (const [rec, sup] of cases) {
      expect(mayAutodialOrText(rec, sup)).toBe(
        evaluateSendEligibility(rec, sup, "promotional").allowed,
      );
    }
  });
});

describe("phone normalisation", () => {
  it("reduces every spelling of one number to the same key", () => {
    const forms = ["5555550100", "555-555-0100", "(555) 555-0100", "555.555.0100", " 555 555 0100 "];
    const keys = new Set(forms.map(normalisePhone));
    expect(keys.size, `these should all be one number: ${forms.join(", ")}`).toBe(1);
  });

  it("keeps genuinely different numbers apart", () => {
    expect(normalisePhone("5555550100")).not.toBe(normalisePhone("5555550101"));
  });
});
