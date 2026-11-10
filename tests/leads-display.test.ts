import { describe, expect, it } from "vitest";

import {
  CALL_ONLY_LABEL,
  MAY_TEXT_LABEL,
  formatLeadSource,
  hasPhoneConsent,
  isReferralSource,
  phoneConsentLabel,
} from "@/lib/leads-display";

describe("formatLeadSource", () => {
  it("labels missing source as Direct", () => {
    expect(formatLeadSource(null)).toBe("Direct");
    expect(formatLeadSource(undefined)).toBe("Direct");
    expect(formatLeadSource("")).toBe("Direct");
  });

  it("formats ref / utm / referrer tags", () => {
    expect(formatLeadSource("ref:realtor")).toBe("Referral · realtor");
    expect(formatLeadSource("utm:google/cpc/spring")).toBe(
      "Campaign · google/cpc/spring",
    );
    expect(formatLeadSource("referrer:brokerage.example.com")).toBe(
      "Referrer · brokerage.example.com",
    );
  });

  it("passes through an unrecognized tag", () => {
    expect(formatLeadSource("weird")).toBe("weird");
  });
});

describe("isReferralSource", () => {
  it("is true only for ref: tags", () => {
    expect(isReferralSource("ref:realtor")).toBe(true);
    expect(isReferralSource("utm:google")).toBe(false);
    expect(isReferralSource(null)).toBe(false);
  });
});

describe("hasPhoneConsent", () => {
  const at = new Date("2026-08-02T15:04:05.000Z");

  it("is true when the timestamp and the consented number are both present and match", () => {
    expect(
      hasPhoneConsent({
        phone: "(555) 555-0123",
        consentAt: at,
        consentPhone: "(555) 555-0123",
      }),
    ).toBe(true);
  });

  it("is false for a legacy row with no consent record at all", () => {
    expect(
      hasPhoneConsent({
        phone: "(555) 555-0123",
        consentAt: null,
        consentPhone: null,
      }),
    ).toBe(false);
  });

  it("is false for a timestamp with no number — it names nobody", () => {
    expect(
      hasPhoneConsent({
        phone: "(555) 555-0123",
        consentAt: at,
        consentPhone: null,
      }),
    ).toBe(false);
  });

  it("is false for a number with no timestamp — that is not a record", () => {
    expect(
      hasPhoneConsent({
        phone: "(555) 555-0123",
        consentAt: null,
        consentPhone: "(555) 555-0123",
      }),
    ).toBe(false);
  });

  it("goes false again when the phone is edited after the tick", () => {
    // Consent attaches to the NUMBER. The old record must not carry over to a
    // number nobody agreed to.
    expect(
      hasPhoneConsent({
        phone: "(555) 555-0999",
        consentAt: at,
        consentPhone: "(555) 555-0123",
      }),
    ).toBe(false);
  });

  it("tolerates surrounding whitespace on either side", () => {
    expect(
      hasPhoneConsent({
        phone: " (555) 555-0123 ",
        consentAt: at,
        consentPhone: "(555) 555-0123",
      }),
    ).toBe(true);
  });

  it("treats undefined fields (a caller that omitted them) as no consent", () => {
    expect(
      hasPhoneConsent({
        phone: "(555) 555-0123",
        consentAt: undefined,
        consentPhone: undefined,
      }),
    ).toBe(false);
  });
});

describe("phoneConsentLabel", () => {
  const at = new Date("2026-08-02T15:04:05.000Z");

  it("says the number may be called and texted when consent is live", () => {
    expect(
      phoneConsentLabel({
        phone: "(555) 555-0123",
        consentAt: at,
        consentPhone: "(555) 555-0123",
      }),
    ).toBe("May call & text");
  });

  it("says CALL ONLY otherwise", () => {
    expect(
      phoneConsentLabel({
        phone: "(555) 555-0123",
        consentAt: null,
        consentPhone: null,
      }),
    ).toContain("CALL ONLY");
  });

  it("says CALL ONLY for a stale record whose number was edited", () => {
    expect(
      phoneConsentLabel({
        phone: "(555) 555-0999",
        consentAt: at,
        consentPhone: "(555) 555-0123",
      }),
    ).toContain("CALL ONLY");
  });

  // Pins the literal so a reword is a deliberate, reviewed change.
  it("uses the pinned consent wording", () => {
    expect(MAY_TEXT_LABEL).toBe("May call & text");
    expect(CALL_ONLY_LABEL).toBe("CALL ONLY - no text/autodial consent");
  });
});
