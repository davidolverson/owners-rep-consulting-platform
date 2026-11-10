import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The TCPA consent record is the point of these tests. A checkbox whose result
 * is not stored is worth nothing, and the parts that make it evidence — a
 * SERVER-generated timestamp, and the exact number the tick was given for —
 * are the parts that cannot be added retroactively.
 */

const insertedValues: Record<string, unknown>[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        insertedValues.push(v);
        return {
          returning: async () => [{ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }],
        };
      },
    }),
  },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));

// Rate limiting is process-local and would trip partway through the file.
vi.mock("@/lib/rate-limit", () => ({
  checkRate: () => ({ allowed: true, retryAfterMs: 0, hitsInWindow: 1 }),
}));

type NotifyPayload = import("@/lib/notify-lead").NewLeadPayload;

const notifyNewLead = vi.fn<(lead: NotifyPayload) => Promise<void>>(
  async () => {},
);
const sendCustomerConfirmation = vi.fn<(lead: NotifyPayload) => Promise<void>>(
  async () => {},
);
vi.mock("@/lib/notify-lead", () => ({
  notifyNewLead: (lead: NotifyPayload) => notifyNewLead(lead),
  sendCustomerConfirmation: (lead: NotifyPayload) =>
    sendCustomerConfirmation(lead),
}));

const { submitLead } = await import("@/lib/actions/submit-lead");

const valid = {
  fullName: "Jane Doe",
  email: "jane@example.com",
  phone: "(555) 555-0123",
  serviceType: "kitchen_remodel" as const,
  projectLocation: "Anytown",
  projectDetails:
    "Looking to redo the kitchen in our Northside bungalow. Want to open it up.",
  estimatedBudget: "25k_100k" as const,
  preferredTimeline: "within_30_days" as const,
  // Real form always stamps this; omitting it now fails closed.
  _formLoadedAt: Date.now() - 5_000,
};

describe("submitLead — TCPA consent record", () => {
  beforeEach(() => {
    insertedValues.length = 0;
    notifyNewLead.mockClear();
    sendCustomerConfirmation.mockClear();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stores consent_at and consent_phone when the box is ticked", async () => {
    const before = Date.now();
    const result = await submitLead({ ...valid, phoneConsent: true });
    const after = Date.now();

    expect(result.ok).toBe(true);
    const row = insertedValues[0]!;
    expect(row.consentAt).toBeInstanceOf(Date);
    expect(row.consentPhone).toBe("(555) 555-0123");

    // The timestamp is the server's own clock, not anything the caller sent.
    const at = (row.consentAt as Date).getTime();
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(after);
  });

  it("ignores any timestamp the client tries to supply", async () => {
    const forged = new Date("1999-01-01T00:00:00.000Z");
    await submitLead({
      ...valid,
      phoneConsent: true,
      // Not part of the schema; a client sending it must have no effect.
      consentAt: forged,
      consent_at: forged.toISOString(),
    } as never);

    const row = insertedValues[0]!;
    expect(row.consentAt).toBeInstanceOf(Date);
    expect((row.consentAt as Date).getFullYear()).toBeGreaterThan(2020);
  });

  it("records the exact number the tick was given for, not a normalized one", async () => {
    await submitLead({ ...valid, phone: "  555-555-0199  ", phoneConsent: true });
    const row = insertedValues[0]!;
    expect(row.phone).toBe("555-555-0199");
    expect(row.consentPhone).toBe(row.phone);
  });

  it("stores nothing when the box is ticked but there is no phone", async () => {
    // The phone field is mandatory, so an empty one fails validation outright
    // and no row — and therefore no consent record — is ever written.
    const result = await submitLead({ ...valid, phone: "", phoneConsent: true });
    expect(result.ok).toBe(false);
    expect(insertedValues).toHaveLength(0);
  });

  it("accepts the lead with a null consent record when the box is unticked", async () => {
    // Call-only, not rejected. The phone on this form is mandatory, so
    // rejecting would cost the lead, and the box may not be made required.
    const result = await submitLead(valid);
    expect(result.ok).toBe(true);
    const row = insertedValues[0]!;
    expect(row.consentAt).toBeNull();
    expect(row.consentPhone).toBeNull();
  });

  it("treats an explicit false the same as an absent tick", async () => {
    const result = await submitLead({ ...valid, phoneConsent: false });
    expect(result.ok).toBe(true);
    expect(insertedValues[0]!.consentAt).toBeNull();
    expect(insertedValues[0]!.consentPhone).toBeNull();
  });

  it("passes the consent record through to the new-lead alert", async () => {
    await submitLead({ ...valid, phoneConsent: true });
    expect(notifyNewLead).toHaveBeenCalledOnce();
    const payload = notifyNewLead.mock.calls[0]![0];
    expect(payload.consentAt).toBeInstanceOf(Date);
    expect(payload.consentPhone).toBe("(555) 555-0123");
  });

  it("tells the alert the number is call-only when nobody ticked", async () => {
    await submitLead(valid);
    const payload = notifyNewLead.mock.calls[0]![0];
    expect(payload.consentAt).toBeNull();
    expect(payload.consentPhone).toBeNull();
  });

  it("never writes a consent record for a honeypot submission", async () => {
    const result = await submitLead({
      ...valid,
      phoneConsent: true,
      _honeypot: "http://spam.example",
    });
    expect(result.ok).toBe(true);
    expect(insertedValues).toHaveLength(0);
  });

  it("refuses a payload with no load timestamp (anti-spam fail-closed)", async () => {
    const { _formLoadedAt: _omit, ...noStamp } = valid;
    const result = await submitLead(noStamp);
    expect(result.ok).toBe(false);
    expect(insertedValues).toHaveLength(0);
  });
});
