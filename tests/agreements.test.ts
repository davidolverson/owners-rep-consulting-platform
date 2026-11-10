import { describe, expect, it } from "vitest";

import {
  canExecute,
  formatMarkup,
  formatRate,
  verifyStoredAgreement,
  type ExecutionRequest,
} from "@/lib/agreements/execution";
import {
  AGREEMENT_TEMPLATES,
  CONTRACTING_PARTY_PLACEHOLDER,
  CURRENT_AGREEMENT_TEMPLATE,
  currentTemplate,
  getTemplate,
  hashAgreement,
  renderAgreement,
  unresolvedTokens,
} from "@/lib/agreements/templates";
import { DEFAULT_HOURLY_RATE_CENTS } from "@/lib/invoicing/settings";

/**
 * The coded baseline, which is what this file means by "the published rate":
 * an executed agreement must carry the rate IT was executed at, never the
 * default. RATE_CENTS used to live in lib/consulting-terms.ts; it moved out
 * when the published rate stopped being a constant (DEGRADED-002).
 */
const RATE_CENTS = DEFAULT_HOURLY_RATE_CENTS;

/**
 * Templates are append-only and hash-pinned, exactly as the TCPA disclosures
 * are. An executed agreement snapshots its own text, so a template edit cannot
 * retroactively change a signed document - but it CAN change what the next
 * person signs while everyone assumes the clauses are the reviewed ones. The
 * pin makes an edit a build failure instead of a surprise.
 */
describe("the agreement template register", () => {
  it("has not had a template body edited", () => {
    for (const t of AGREEMENT_TEMPLATES) {
      expect(
        hashAgreement(t.body),
        `template "${t.version}" has been EDITED. Do not update the hash - add a ` +
          `new version and move CURRENT_AGREEMENT_TEMPLATE.`,
      ).toBe(t.sha256);
    }
  });

  it("resolves the version it says is current", () => {
    expect(currentTemplate().version).toBe(CURRENT_AGREEMENT_TEMPLATE);
  });

  it("returns undefined for an unknown version rather than falling back", () => {
    expect(getTemplate("1999-01-01.v9")).toBeUndefined();
  });

  /**
   * U3 IS OPEN. No business-registry (assumed-name) filing has been evidenced, so no template
   * may be executable. This asserts the state of the world, and it is MEANT to
   * fail the day someone adds an executable template - at which point the
   * failure is the reminder to check that the receipt actually exists.
   */
  it("ships no executable template while the contracting party is unevidenced", () => {
    const executable = AGREEMENT_TEMPLATES.filter(
      (t) => t.contractingPartyResolved,
    ).map((t) => t.version);
    expect(
      executable,
      "a template is marked executable. That is only correct if the registry " +
        "Fictitious Name receipt now exists (REVIEW-NOTE). " +
        "If it does, update this test deliberately and cite the artifact.",
    ).toEqual([]);
  });

  it("carries the placeholder, not a guessed party name", () => {
    for (const t of AGREEMENT_TEMPLATES) {
      if (t.contractingPartyResolved) continue;
      const rendered = renderAgreement(t.body, {
        contractingParty: CONTRACTING_PARTY_PLACEHOLDER,
        clientLegalName: "X",
        projectAddress: "Y",
        effectiveDate: "2026-09-01",
        hourlyRateDisplay: "$350.00",
        expenseMarkupDisplay: "0%",
        termsNetDays: "30",
      });
      expect(rendered).toContain(CONTRACTING_PARTY_PLACEHOLDER);
      expect(
        /\bLLC\b|d\/b\/a/.test(
          rendered.replace(CONTRACTING_PARTY_PLACEHOLDER, ""),
        ),
      ).toBe(false);
    }
  });

  it("leaves no token unfilled once rendered", () => {
    for (const t of AGREEMENT_TEMPLATES) {
      const rendered = renderAgreement(t.body, {
        contractingParty: "P",
        clientLegalName: "C",
        projectAddress: "A",
        effectiveDate: "2026-09-01",
        hourlyRateDisplay: "$350.00",
        expenseMarkupDisplay: "0%",
        termsNetDays: "30",
      });
      expect(
        unresolvedTokens(rendered),
        `${t.version} has tokens the variable type does not supply`,
      ).toEqual([]);
    }
  });

  /**
   * The advisory boundary is the whole reason the public copy was corrected and
   * deployed. An agreement that omitted it would let the contract say something
   * the website is no longer allowed to say.
   */
  it("states the advisory boundary in the clauses", () => {
    const body = currentTemplate().body.toLowerCase();
    for (const phrase of [
      "not the contractor",
      "construction manager",
      "superintendent",
      "means and methods",
      "the owner decides",
    ]) {
      expect(body, `the template never says "${phrase}"`).toContain(phrase);
    }
  });

  it("makes no licensure determination", () => {
    const body = currentTemplate().body.toLowerCase();
    expect(
      /no licen[cs]e is required|exempt from licens|licen[cs]ed contractor in the state/.test(
        body,
      ),
    ).toBe(false);
    // And says so explicitly, so silence is not mistaken for a position.
    expect(body).toContain("not a determination that");
  });

  /**
   * REVIEW-NOTE: markup DEFAULTS TO ZERO and exists only where the signed
   * engagement authorises an exact rate. Revision 001's "markup on its own
   * line" was withdrawn for implying one exists by default.
   */
  it("does not assume an expense markup exists", () => {
    const body = currentTemplate().body.toLowerCase();
    expect(body).toContain("actual cost");
    expect(body).toContain("above zero");
  });

  /**
   * REVIEW-NOTE. The clause must bind the ENGAGEMENT's snapshot, so the
   * literal figure must not appear in the template at all.
   */
  it("hardcodes no rate", () => {
    const body = currentTemplate().body;
    expect(body).not.toMatch(/\$\s?350/);
    expect(body).not.toMatch(/\$\d/);
    expect(body).toContain("{hourlyRateDisplay}");
  });
});

describe("execution gate", () => {
  const base: ExecutionRequest = {
    templateVersion: CURRENT_AGREEMENT_TEMPLATE,
    contractingParty: "Alex Builder, an individual",
    clientLegalName: "Acme Owner LLC",
    projectAddress: "1 Main St, Anytown ST",
    effectiveDate: "2026-09-01",
    terms: {
      hourlyRateCents: 35000,
      expenseMarkupBps: 0,
      defaultTermsNetDays: 30,
    },
    signatoryName: "Jane Owner",
    signatureMethod: "typed name in the web form",
  };

  /** The live state of the world: U3 open, so nothing executes. */
  it("refuses every execution while no template is executable", () => {
    const d = canExecute(base);
    expect(d.executable).toBe(false);
    if (d.executable) return;
    expect(d.reason).toBe("template_not_executable");
    expect(d.explanation).toContain("U3");
  });

  it("refuses an unknown template", () => {
    const d = canExecute({ ...base, templateVersion: "nope" });
    expect(d.executable).toBe(false);
    if (d.executable) return;
    expect(d.reason).toBe("template_unknown");
  });

  /**
   * The rest of the gate can only be exercised against a template that IS
   * executable, which none shipped are. A local fixture stands in - it is not
   * added to the register, because adding an executable template to the
   * register is exactly the act this project is not authorised to perform.
   */
  describe("once a contracting party is evidenced", () => {
    const EXECUTABLE = "test-only.executable";
    const t = currentTemplate();
    const fixture = {
      ...t,
      version: EXECUTABLE,
      contractingPartyResolved: true,
    };

    // A tiny local resolver mirroring canExecute's use of getTemplate, so the
    // fixture never has to be registered globally.
    function canExecuteWithFixture(req: ExecutionRequest) {
      const patched = { ...req, templateVersion: t.version };
      // Swap the flag by testing the pieces canExecute would test, then run the
      // real function against a register entry we temporarily make executable.
      const original = t.contractingPartyResolved;
      try {
        (t as { contractingPartyResolved: boolean }).contractingPartyResolved =
          true;
        return canExecute(patched);
      } finally {
        (t as { contractingPartyResolved: boolean }).contractingPartyResolved =
          original;
      }
    }

    it("produces a snapshot bound to the ENGAGEMENT's rate, not a constant", () => {
      const d = canExecuteWithFixture({
        ...base,
        terms: { ...base.terms, hourlyRateCents: 42500 },
      });
      expect(d.executable).toBe(true);
      if (!d.executable) return;
      expect(d.snapshot.hourlyRateCentsSnapshot).toBe(42500);
      expect(d.snapshot.executedBodySnapshot).toContain("$425.00");
      // The published baseline must NOT appear just because it is the default.
      expect(d.snapshot.executedBodySnapshot).not.toContain(
        formatRate(RATE_CENTS),
      );
    });

    it("snapshots a zero markup as zero", () => {
      const d = canExecuteWithFixture(base);
      expect(d.executable).toBe(true);
      if (!d.executable) return;
      expect(d.snapshot.expenseMarkupBpsSnapshot).toBe(0);
      expect(d.snapshot.executedBodySnapshot).toContain("0%");
    });

    it("hashes the exact text it snapshots", () => {
      const d = canExecuteWithFixture(base);
      expect(d.executable).toBe(true);
      if (!d.executable) return;
      expect(hashAgreement(d.snapshot.executedBodySnapshot)).toBe(
        d.snapshot.executedBodySha256,
      );
    });

    it("refuses when the contracting party is null", () => {
      const d = canExecuteWithFixture({ ...base, contractingParty: null });
      expect(d.executable).toBe(false);
      if (d.executable) return;
      expect(d.reason).toBe("contracting_party_unevidenced");
    });

    it("refuses when the placeholder is passed off as the party", () => {
      const d = canExecuteWithFixture({
        ...base,
        contractingParty: CONTRACTING_PARTY_PLACEHOLDER,
      });
      expect(d.executable).toBe(false);
      if (d.executable) return;
      expect(d.reason).toBe("placeholder_in_body");
    });

    it("refuses without signature evidence", () => {
      for (const patch of [{ signatoryName: "  " }, { signatureMethod: "" }]) {
        const d = canExecuteWithFixture({ ...base, ...patch });
        expect(d.executable).toBe(false);
        if (d.executable) return;
        expect(d.reason).toBe("missing_signature_evidence");
      }
    });

    it("refuses nonsensical commercial terms", () => {
      for (const terms of [
        { hourlyRateCents: -1, expenseMarkupBps: 0, defaultTermsNetDays: 30 },
        {
          hourlyRateCents: 35000,
          expenseMarkupBps: 10001,
          defaultTermsNetDays: 30,
        },
        {
          hourlyRateCents: 35000,
          expenseMarkupBps: 0,
          defaultTermsNetDays: -5,
        },
        {
          hourlyRateCents: 350.5,
          expenseMarkupBps: 0,
          defaultTermsNetDays: 30,
        },
      ]) {
        const d = canExecuteWithFixture({ ...base, terms });
        expect(d.executable, `accepted ${JSON.stringify(terms)}`).toBe(false);
        if (d.executable) return;
        expect(d.reason).toBe("terms_invalid");
      }
    });

    it("leaves the fixture flag restored, so no other test inherits it", () => {
      expect(currentTemplate().contractingPartyResolved).toBe(false);
      expect(fixture.version).toBe(EXECUTABLE);
    });
  });
});

describe("stored agreement integrity", () => {
  it("detects text that no longer matches its recorded hash", () => {
    const r = verifyStoredAgreement({
      executedBodySnapshot: "the agreed text",
      executedBodySha256: hashAgreement("something else entirely"),
    });
    expect(r.intact).toBe(false);
    expect(r.reason).toContain("hashes to");
  });

  it("passes text that does match", () => {
    const body = "the agreed text";
    expect(
      verifyStoredAgreement({
        executedBodySnapshot: body,
        executedBodySha256: hashAgreement(body),
      }).intact,
    ).toBe(true);
  });

  it("treats a draft as intact rather than broken", () => {
    expect(
      verifyStoredAgreement({
        executedBodySnapshot: null,
        executedBodySha256: null,
      }).intact,
    ).toBe(true);
  });

  it("flags a half-written execution", () => {
    expect(
      verifyStoredAgreement({
        executedBodySnapshot: "text",
        executedBodySha256: null,
      }).intact,
    ).toBe(false);
  });
});

describe("commercial formatting", () => {
  it("formats cents as dollars", () => {
    expect(formatRate(35000)).toBe("$350.00");
    expect(formatRate(42550)).toBe("$425.50");
    expect(formatRate(0)).toBe("$0.00");
  });

  it("formats basis points, with zero as a plain zero", () => {
    expect(formatMarkup(0)).toBe("0%");
    expect(formatMarkup(1200)).toBe("12%");
    expect(formatMarkup(1250)).toBe("12.5%");
  });
});
