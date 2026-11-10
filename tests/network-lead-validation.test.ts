import { describe, expect, it } from "vitest";

import { leadInputSchema } from "@/lib/validators/lead";

/**
 * ONE FLAT SCHEMA, THREE FIELD SETS, ENFORCED BOTH WAYS.
 *
 * `leadInputSchema` is a flat object plus a superRefine rather than a
 * discriminated union, because the client resolves it through react-hook-form
 * and a union OUTPUT type does not describe the single flat form state the
 * component holds. That design choice moves the whole enforcement into one
 * refinement function, which is a single place for a whole business line's
 * rules to be silently dropped.
 *
 * What the refinement has to do, in both directions:
 *
 *   network      REQUIRES a destination key and a request type
 *   network      REJECTS the construction/consulting answers and site photos
 *   consulting   REJECTS the network fields
 *   remodel      same as consulting (kind absent reads as remodel)
 *
 * The rejections are not tidiness. The database says the same thing in
 * `leads_network_key_matches_kind`, so a payload the schema lets through
 * becomes a 500 at insert instead of a field error - and a payload carrying
 * answers nobody was asked did not come from this form.
 *
 * Every case is built from ONE shared valid base, so a failure is attributable
 * to the field under test rather than to a typo in a bespoke fixture.
 */

/** A complete, valid submission with no business-line fields on it at all. */
const base = {
  fullName: "Dana Reed",
  email: "Dana.Reed@Example.com",
  phone: "(555) 555-0134",
  serviceType: "other" as const,
  projectLocation: "n/a - network enquiry",
  projectDetails:
    "I saw the coastal residences on your site and would like the current availability and pricing.",
  estimatedBudget: "not_sure" as const,
  preferredTimeline: "flexible" as const,
};

const networkPayload = {
  ...base,
  leadKind: "network" as const,
  networkInterestKey: "partner-resort" as const,
  networkRequestType: "information" as const,
};

const consultingPayload = {
  ...base,
  leadKind: "consulting" as const,
  consultingEngagement: "consultation" as const,
  clientRole: "investor" as const,
  projectValueBand: "100k_500k" as const,
};

/** Paths of every issue a parse produced, for asserting WHICH field failed. */
function issuePaths(input: unknown): string[] {
  const result = leadInputSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((i) => i.path.join("."));
}

describe("the shared base is valid, so every rejection below is attributable", () => {
  /**
   * THE ANCHOR. If the base fixture were malformed - a short projectDetails, a
   * bad phone - every `rejects` assertion in this file would pass for the
   * wrong reason and the refinement could be deleted entirely without a single
   * failure. Both well-formed arms are proved first.
   */
  it("accepts a well-formed network payload", () => {
    const result = leadInputSchema.safeParse(networkPayload);
    expect(
      result.success,
      `the network base is invalid: ${JSON.stringify(issuePaths(networkPayload))}`,
    ).toBe(true);
  });

  it("accepts a well-formed consulting payload", () => {
    const result = leadInputSchema.safeParse(consultingPayload);
    expect(
      result.success,
      `the consulting base is invalid: ${JSON.stringify(issuePaths(consultingPayload))}`,
    ).toBe(true);
  });
});

describe("a network enquiry must name what it is about", () => {
  it("rejects a network payload with no destination key", () => {
    const { networkInterestKey: _drop, ...payload } = networkPayload;
    expect(leadInputSchema.safeParse(payload).success).toBe(false);
    // The PATH matters as much as the rejection: without it the form shows a
    // form-level error with nothing to focus, which is a dead button.
    expect(issuePaths(payload)).toContain("networkInterestKey");
  });

  it("rejects a network payload with no request type", () => {
    const { networkRequestType: _drop, ...payload } = networkPayload;
    expect(leadInputSchema.safeParse(payload).success).toBe(false);
    expect(issuePaths(payload)).toContain("networkRequestType");
  });

  it("rejects a network payload missing BOTH, naming both fields", () => {
    const { networkInterestKey: _a, networkRequestType: _b, ...payload } =
      networkPayload;
    const paths = issuePaths(payload);
    expect(paths).toContain("networkInterestKey");
    expect(paths).toContain("networkRequestType");
  });
});

describe("a network enquiry must not carry answers nobody asked for", () => {
  const foreign: [string, Record<string, unknown>][] = [
    ["projectValueBand", { projectValueBand: "100k_500k" }],
    ["clientRole", { clientRole: "investor" }],
    ["consultingEngagement", { consultingEngagement: "coaching" }],
  ];

  it.each(foreign)("rejects a network payload carrying %s", (field, patch) => {
    const payload = { ...networkPayload, ...patch };
    expect(
      leadInputSchema.safeParse(payload).success,
      `${field} was accepted on a network enquiry`,
    ).toBe(false);
    expect(issuePaths(payload)).toContain(field);
  });

  it("rejects a network payload carrying site photos", () => {
    // A network enquiry is a question about somebody else's business. There is
    // no jobsite, so a photo is either a confused client or a tampered
    // payload, and storing it would attach media to a lead nobody can act on.
    const payload = {
      ...networkPayload,
      photos: [
        {
          filename: "kitchen.jpg",
          contentType: "image/jpeg" as const,
          dataBase64: "iVBORw0KGgo=",
        },
      ],
    };
    expect(leadInputSchema.safeParse(payload).success).toBe(false);
    expect(issuePaths(payload)).toContain("photos");
  });

  it("an EMPTY photo array is not a rejection", () => {
    // The branch that DIFFERS. A client that always sends `photos: []` is
    // sending no photos, and failing it would break the intake for a payload
    // that carries nothing.
    expect(
      leadInputSchema.safeParse({ ...networkPayload, photos: [] }).success,
    ).toBe(true);
  });
});

describe("the other two lines must not carry the network fields", () => {
  const otherLines: [string, Record<string, unknown>][] = [
    ["consulting", consultingPayload],
    // Kind absent reads as remodel; the same rule has to hold for it, because
    // the database constraint does not care which of the two it was.
    ["remodel (leadKind absent)", base],
  ];

  const networkFields: [string, Record<string, unknown>][] = [
    ["networkInterestKey", { networkInterestKey: "partner-platform" }],
    ["networkRequestType", { networkRequestType: "introduction" }],
  ];

  for (const [lineName, linePayload] of otherLines) {
    it.each(networkFields)(
      `rejects a ${lineName} payload carrying %s`,
      (field, patch) => {
        const payload = { ...linePayload, ...patch };
        expect(
          leadInputSchema.safeParse(payload).success,
          `${field} was accepted on a ${lineName} submission`,
        ).toBe(false);
        expect(issuePaths(payload)).toContain(field);
      },
    );
  }
});

describe("the shared anti-abuse plumbing survives the new arm", () => {
  /**
   * ⛔ WHY THIS IS HERE AT ALL.
   *
   * There is exactly one lead form on this site, and the stated reason is that
   * a second one would have to re-implement the honeypot, the min-fill-time
   * stamp, the TCPA consent control and the source capture - each of which is
   * a silent-failure bug the day somebody forgets it. Adding a third INTAKE
   * ARM to the one form is the same hazard at a smaller scale: an arm that
   * quietly stopped accepting `_honeypot` or `_formLoadedAt` would still
   * submit leads perfectly well, with the spam gates disarmed and nothing
   * failing anywhere.
   */
  const armed = {
    ...networkPayload,
    _honeypot: "",
    _formLoadedAt: 1_755_000_000_000,
    phoneConsent: true,
    source: "ref:network",
  };

  it("accepts the honeypot, the load stamp, the consent flag and the source", () => {
    const result = leadInputSchema.safeParse(armed);
    expect(
      result.success,
      `anti-abuse fields rejected on the network arm: ${JSON.stringify(issuePaths(armed))}`,
    ).toBe(true);
  });

  it("carries all four through to the parsed output", () => {
    // Accepting a field and then stripping it is the same outcome as never
    // having it: the submit action reads these off the parsed value, so a
    // dropped `_formLoadedAt` disarms the min-fill-time gate silently.
    const result = leadInputSchema.safeParse(armed);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data._honeypot).toBe("");
    expect(result.data._formLoadedAt).toBe(1_755_000_000_000);
    expect(result.data.phoneConsent).toBe(true);
    expect(result.data.source).toBe("ref:network");
  });

  it("a filled honeypot is still ACCEPTED here, because the gate is not this layer", () => {
    // Deliberate, and worth pinning: rejecting in the schema would tell a bot
    // exactly which field gave it away. The honeypot is checked in the submit
    // action. A future "tidy-up" that moves the rejection here would make the
    // trap self-announcing.
    expect(
      leadInputSchema.safeParse({ ...armed, _honeypot: "spam" }).success,
    ).toBe(true);
  });

  it("an unticked consent box is not a rejection", () => {
    // Consent may not be a condition of service, and the phone field is
    // mandatory, so refusing an unticked submission would cost the lead.
    expect(
      leadInputSchema.safeParse({ ...networkPayload, phoneConsent: false }).success,
    ).toBe(true);
    expect(leadInputSchema.safeParse(networkPayload).success).toBe(true);
  });
});

describe("the base field rules still apply to a network payload", () => {
  it("rejects a network payload with a bad email", () => {
    // VERIFY THE VERIFIER for the whole file: the network arm returns early
    // from the refinement, and this proves the object-level rules still ran.
    expect(
      leadInputSchema.safeParse({ ...networkPayload, email: "not-an-email" })
        .success,
    ).toBe(false);
  });

  it("rejects a destination key that is not one of the five", () => {
    expect(
      leadInputSchema.safeParse({
        ...networkPayload,
        networkInterestKey: "some-other-place",
      }).success,
    ).toBe(false);
  });

  it("rejects a request type that is not one of the three", () => {
    expect(
      leadInputSchema.safeParse({
        ...networkPayload,
        networkRequestType: "partnership",
      }).success,
    ).toBe(false);
  });
});
