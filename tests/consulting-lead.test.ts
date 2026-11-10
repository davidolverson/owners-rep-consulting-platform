import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  budgetFromProjectValueBand,
  isConsultingLead,
  isPartnerSource,
} from "@/lib/leads-display";
import {
  clientRoleLabels,
  clientRoles,
  consultingEngagementLabels,
  consultingEngagements,
  leadInputSchema,
  leadKindLabels,
  leadKinds,
  projectValueBandLabels,
  projectValueBands,
} from "@/lib/validators/lead";
import {
  clientRoleEnum,
  consultingEngagementEnum,
  leadKindEnum,
  projectValueBandEnum,
} from "@/lib/db/schema/leads";

/**
 * The second business line, on the lead side.
 *
 * Two things here are load-bearing and neither is obvious from reading the
 * code that uses them:
 *
 *  1. `lead_kind` is NULLABLE, and NULL means remodel. Every row written before
 *     2026-08-04 has no kind at all. A "not consulting" test written as
 *     `kind !== 'consulting'` is right; one written as `kind === 'remodel'`
 *     silently drops the entire back catalogue.
 *  2. `estimated_budget` is NOT NULL and is read on six surfaces, but the
 *     consulting form never asks for a budget. The stored value is DERIVED from
 *     the project-value band, and the derivation must only ever widen - storing
 *     a narrower budget than the inquirer implied would be putting a number in
 *     their mouth.
 */

describe("isConsultingLead", () => {
  it("is true only for the exact string", () => {
    expect(isConsultingLead("consulting")).toBe(true);
  });

  it("reads a legacy NULL row as remodel, not as unknown", () => {
    // Every row written before the migration. If this ever flips, the admin
    // starts tagging four years of remodel leads as consulting.
    expect(isConsultingLead(null)).toBe(false);
    expect(isConsultingLead(undefined)).toBe(false);
  });

  it("rejects near-misses rather than guessing", () => {
    expect(isConsultingLead("remodel")).toBe(false);
    expect(isConsultingLead("Consulting")).toBe(false);
    expect(isConsultingLead("consult")).toBe(false);
    expect(isConsultingLead("")).toBe(false);
  });
});

describe("isPartnerSource", () => {
  it("recognises the partner door", () => {
    expect(isPartnerSource("ref:partner")).toBe(true);
    expect(isPartnerSource("ref:partner-gc")).toBe(true);
  });

  it("does not claim a consulting client as a partner", () => {
    expect(isPartnerSource("ref:consulting")).toBe(false);
    expect(isPartnerSource("ref:realtor")).toBe(false);
    expect(isPartnerSource(null)).toBe(false);
    expect(isPartnerSource(undefined)).toBe(false);
  });
});

describe("budgetFromProjectValueBand", () => {
  it("maps every published band", () => {
    expect(budgetFromProjectValueBand("under_25k")).toBe("5k_25k");
    expect(budgetFromProjectValueBand("25k_100k")).toBe("25k_100k");
    expect(budgetFromProjectValueBand("100k_500k")).toBe("100k_plus");
    expect(budgetFromProjectValueBand("500k_plus")).toBe("100k_plus");
    expect(budgetFromProjectValueBand("not_sure")).toBe("not_sure");
  });

  it("covers the whole enum, so a new band cannot land unmapped and silent", () => {
    for (const band of projectValueBands) {
      const mapped = budgetFromProjectValueBand(band);
      // "not_sure" is a legitimate answer for exactly one band. Any OTHER band
      // mapping to it means somebody added a member and forgot the map.
      if (band !== "not_sure") {
        expect(mapped, `${band} has no budget mapping`).not.toBe("not_sure");
      }
    }
  });

  it("never narrows: a sub-$25K project is never filed as $100K+", () => {
    expect(budgetFromProjectValueBand("under_25k")).not.toBe("100k_plus");
    expect(budgetFromProjectValueBand("under_25k")).not.toBe("25k_100k");
  });

  it("falls back to not_sure rather than guessing on junk", () => {
    expect(budgetFromProjectValueBand(undefined)).toBe("not_sure");
    expect(budgetFromProjectValueBand(null)).toBe("not_sure");
    expect(budgetFromProjectValueBand("")).toBe("not_sure");
    expect(budgetFromProjectValueBand("1m_plus")).toBe("not_sure");
    // A prototype-pollution style key must not resolve to a function.
    expect(budgetFromProjectValueBand("toString")).toBe("not_sure");
    expect(budgetFromProjectValueBand("constructor")).toBe("not_sure");
  });
});

describe("validator members match the pgEnums", () => {
  // Same anti-drift device as tests/services.test.ts. The validator duplicates
  // these lists so the client bundle never imports drizzle; this is what keeps
  // the duplicate honest.
  it("lead_kind", () => {
    expect([...leadKinds].sort()).toEqual([...leadKindEnum.enumValues].sort());
  });

  it("consulting_engagement", () => {
    expect([...consultingEngagements].sort()).toEqual(
      [...consultingEngagementEnum.enumValues].sort(),
    );
  });

  it("client_role", () => {
    expect([...clientRoles].sort()).toEqual(
      [...clientRoleEnum.enumValues].sort(),
    );
  });

  it("project_value_band", () => {
    expect([...projectValueBands].sort()).toEqual(
      [...projectValueBandEnum.enumValues].sort(),
    );
  });

  it("every member has a label", () => {
    for (const k of leadKinds) expect(leadKindLabels[k]).toBeTruthy();
    for (const e of consultingEngagements) {
      expect(consultingEngagementLabels[e]).toBeTruthy();
    }
    for (const r of clientRoles) expect(clientRoleLabels[r]).toBeTruthy();
    for (const b of projectValueBands) {
      expect(projectValueBandLabels[b]).toBeTruthy();
    }
  });

  it("uses plain hyphens in the value-band labels, never dashes", () => {
    for (const b of projectValueBands) {
      expect(projectValueBandLabels[b]).not.toMatch(/[–—]/);
    }
  });
});

describe("leadInputSchema — consulting fields", () => {
  const base = {
    fullName: "Jane Doe",
    email: "jane@example.com",
    phone: "(555) 555-0123",
    serviceType: "full_renovation" as const,
    projectLocation: "Anytown",
    projectDetails:
      "Builder is three weeks behind and the change orders keep coming.",
    estimatedBudget: "not_sure" as const,
    preferredTimeline: "flexible" as const,
  };

  it("accepts a submission with none of them (the remodel form)", () => {
    const parsed = leadInputSchema.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.leadKind).toBeUndefined();
      expect(parsed.data.projectValueBand).toBeUndefined();
    }
  });

  it("accepts a full consulting submission", () => {
    const parsed = leadInputSchema.safeParse({
      ...base,
      leadKind: "consulting",
      consultingEngagement: "project_management",
      clientRole: "investor",
      projectValueBand: "100k_500k",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a value outside each enum", () => {
    expect(
      leadInputSchema.safeParse({ ...base, leadKind: "consultation" }).success,
    ).toBe(false);
    expect(
      leadInputSchema.safeParse({ ...base, clientRole: "landlord" }).success,
    ).toBe(false);
    expect(
      leadInputSchema.safeParse({ ...base, projectValueBand: "1m_plus" })
        .success,
    ).toBe(false);
  });

  it("does not default leadKind — a default would desync LeadInput from the form's input type", () => {
    const parsed = leadInputSchema.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect("leadKind" in parsed.data).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// submitLead — the derivation happens on the SERVER, not on trust.
// ---------------------------------------------------------------------------

const insertedValues: Record<string, unknown>[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        insertedValues.push(v);
        return {
          returning: async () => [
            { id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" },
          ],
        };
      },
    }),
  },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRate: () => ({ allowed: true, retryAfterMs: 0, hitsInWindow: 1 }),
}));

type NotifyPayload = import("@/lib/notify-lead").NewLeadPayload;
const notifyNewLead = vi.fn<(lead: NotifyPayload) => Promise<void>>(
  async () => {},
);
vi.mock("@/lib/notify-lead", () => ({
  notifyNewLead: (lead: NotifyPayload) => notifyNewLead(lead),
  sendCustomerConfirmation: async () => {},
}));

const { submitLead } = await import("@/lib/actions/submit-lead");

const validConsulting = {
  fullName: "Marie Curie",
  email: "marie@example.com",
  phone: "(555) 555-0144",
  serviceType: "addition" as const,
  projectLocation: "West County",
  projectDetails:
    "Rear addition, three bids forty thousand apart, need them levelled.",
  estimatedBudget: "not_sure" as const,
  preferredTimeline: "flexible" as const,
  leadKind: "consulting" as const,
  consultingEngagement: "consultation" as const,
  clientRole: "homeowner" as const,
  projectValueBand: "100k_500k" as const,
  _formLoadedAt: Date.now() - 5_000,
};

describe("submitLead — consulting intake", () => {
  beforeEach(() => {
    insertedValues.length = 0;
    notifyNewLead.mockClear();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores the consulting answers", async () => {
    const result = await submitLead(validConsulting);
    expect(result.ok).toBe(true);
    const row = insertedValues[0]!;
    expect(row.leadKind).toBe("consulting");
    expect(row.consultingEngagement).toBe("consultation");
    expect(row.clientRole).toBe("homeowner");
    expect(row.projectValueBand).toBe("100k_500k");
  });

  it("derives estimated_budget from the band and ignores what the client sent", async () => {
    // A tampered payload claiming a tiny budget against a $100K-$500K project.
    await submitLead({ ...validConsulting, estimatedBudget: "under_5k" });
    expect(insertedValues[0]!.estimatedBudget).toBe("100k_plus");
  });

  it("never leaves estimated_budget unset — the column is NOT NULL", async () => {
    await submitLead({
      ...validConsulting,
      projectValueBand: undefined,
    });
    expect(insertedValues[0]!.estimatedBudget).toBe("not_sure");
  });

  it("defaults an absent leadKind to remodel and writes no consulting answers", async () => {
    const { leadKind: _k, ...noKind } = validConsulting;
    void _k;
    await submitLead(noKind);
    const row = insertedValues[0]!;
    expect(row.leadKind).toBe("remodel");
    expect(row.consultingEngagement).toBeNull();
    expect(row.clientRole).toBeNull();
    expect(row.projectValueBand).toBeNull();
  });

  it("does not let a remodel submission smuggle in consulting answers", async () => {
    // The remodel form never sends these. If something does, storing them
    // would put answers on a row that never asked the questions - and the
    // budget must stay the one the remodel form actually collected.
    await submitLead({
      ...validConsulting,
      leadKind: "remodel",
      estimatedBudget: "5k_25k",
    });
    const row = insertedValues[0]!;
    expect(row.clientRole).toBeNull();
    expect(row.consultingEngagement).toBeNull();
    expect(row.projectValueBand).toBeNull();
    expect(row.estimatedBudget).toBe("5k_25k");
  });

  it("passes the business line through to the owner alert", async () => {
    await submitLead(validConsulting);
    expect(notifyNewLead).toHaveBeenCalledOnce();
    const payload = notifyNewLead.mock.calls[0]![0];
    expect(payload.leadKind).toBe("consulting");
    expect(payload.consultingEngagement).toBe("consultation");
    expect(payload.projectValueBand).toBe("100k_500k");
    expect(payload.estimatedBudget).toBe("100k_plus");
  });

  it("still records TCPA consent on the consulting form", async () => {
    // The consulting variant reuses the one lead form, so it inherits the
    // consent control. This is the assertion that catches a future refactor
    // that forks the form and drops it.
    await submitLead({ ...validConsulting, phoneConsent: true });
    const row = insertedValues[0]!;
    expect(row.consentAt).toBeInstanceOf(Date);
    expect(row.consentPhone).toBe("(555) 555-0144");
  });

  it("stores an unticked consulting lead as call-only", async () => {
    await submitLead(validConsulting);
    expect(insertedValues[0]!.consentAt).toBeNull();
    expect(insertedValues[0]!.consentPhone).toBeNull();
  });
});
