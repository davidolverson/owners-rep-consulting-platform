import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The wiring half of REVIEW-NOTE.
 *
 * tests/jurisdiction-gate.test.ts proves the decision is right. This proves the
 * decision is actually consulted, on every path that can leave work billable,
 * and that a refusal stops the write rather than merely being returned
 * alongside it.
 *
 * That second part is the one worth having. An action that calls the guard,
 * ignores the answer, and inserts anyway would satisfy a test that only checked
 * the return value, so every refusal case here also asserts the table was never
 * touched.
 *
 * Mock preamble follows tests/actions/clients.test.ts, including the top-level
 * `await import` after the vi.mock calls.
 */

type Row = Record<string, unknown>;

const inserted: Row[] = [];
const updated: Row[] = [];
let refusal: string | null = null;

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (v: Row) => {
        inserted.push(v);
        return {
          returning: async () => [{ id: "11111111-2222-4333-8444-555555555555" }],
        };
      },
    }),
    update: () => ({
      set: (v: Row) => {
        updated.push(v);
        return {
          // `.where(...)` is awaited directly on one path and has `.returning()`
          // called on its result on another, so it must be both a thenable and
          // an object carrying that method.
          where: () =>
            Object.assign(Promise.resolve([]), {
              returning: async () => [{ clientId: "c1" }],
            }),
        };
      },
    }),
    transaction: async (fn: (tx: unknown) => Promise<void>) => {
      await fn({
        insert: () => ({ values: (v: Row) => { inserted.push(v); return Promise.resolve([]); } }),
      });
    },
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => [{ clientId: "c1" }] }) }),
    }),
  },
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: async () => ({ user: { id: "u1", email: "admin@example.com" } }),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

/**
 * The guard itself is mocked so these tests can drive both answers without
 * standing up a database. What it decides is covered directly elsewhere; what
 * matters here is that the caller obeys it.
 */
vi.mock("@/lib/jurisdiction/require-gate", () => ({
  refuseEngagementStatus: async () => refusal,
  refuseTimeEntry: async () => refusal,
  readJurisdictionReview: async () => null,
}));

const { createEngagement, updateEngagement, setEngagementStatus } = await import(
  "@/lib/actions/engagements"
);
const { createTimeEntry, createTimeEntriesBulk } = await import(
  "@/lib/actions/time-entries"
);

const ENGAGEMENT_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const CLIENT_ID = "11111111-2222-4333-8444-555555555555";

/** Raw form shape: the schema parses dollars and percent, not cents and bps. */
function engagementInput(status: string) {
  return {
    clientId: CLIENT_ID,
    title: "Owner's rep - Toronto rebuild",
    hourlyRate: "350",
    markupPercent: "0",
    defaultTermsNetDays: 30,
    status,
  };
}

function timeEntryInput() {
  return {
    engagementId: ENGAGEMENT_ID,
    workDate: "2026-08-07",
    hours: "2.5",
    description: "Bid levelling",
  };
}

beforeEach(() => {
  inserted.length = 0;
  updated.length = 0;
  refusal = null;
});

describe("engagement formation obeys the jurisdiction gate", () => {
  it("blocks creation into a billable status and writes nothing", async () => {
    refusal = "A new engagement starts as a draft.";
    const result = await createEngagement(engagementInput("active"));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(refusal);
    expect(inserted).toHaveLength(0);
  });

  it("allows creation when the gate does not object", async () => {
    refusal = null;
    const result = await createEngagement(engagementInput("draft"));
    expect(result.ok).toBe(true);
    expect(inserted).toHaveLength(1);
  });

  it("blocks an update that would move an engagement into a billable status", async () => {
    refusal = "The jurisdiction review records a decision to decline this work.";
    const result = await updateEngagement(ENGAGEMENT_ID, engagementInput("active"));
    expect(result.ok).toBe(false);
    expect(updated).toHaveLength(0);
  });

  it("blocks the status dropdown, which is the quiet path", async () => {
    refusal = "The jurisdiction review has not been decided yet.";
    const result = await setEngagementStatus(ENGAGEMENT_ID, "active");
    expect(result.ok).toBe(false);
    expect(result.error).toBe(refusal);
    expect(updated).toHaveLength(0);
  });

  it("allows the status change once the gate permits", async () => {
    refusal = null;
    const result = await setEngagementStatus(ENGAGEMENT_ID, "active");
    expect(result.ok).toBe(true);
    expect(updated).toHaveLength(1);
  });
});

describe("time logging obeys the jurisdiction gate", () => {
  /**
   * This is the path that was actually open. `createTimeEntry` never looked at
   * the engagement at all, so a draft engagement could accumulate hours and be
   * invoiced without passing through a billable status once.
   */
  it("blocks a single entry and writes nothing", async () => {
    refusal = "Time cannot be logged against this engagement yet.";
    const result = await createTimeEntry(timeEntryInput());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Time cannot be logged");
    expect(inserted).toHaveLength(0);
  });

  it("blocks the whole timesheet batch rather than saving part of it", async () => {
    refusal = "Time cannot be logged against this engagement yet.";
    const result = await createTimeEntriesBulk({
      entries: [timeEntryInput(), { ...timeEntryInput(), workDate: "2026-08-08" }],
    });
    expect(result.ok).toBe(false);
    expect(inserted).toHaveLength(0);
  });

  it("allows time once the gate permits", async () => {
    refusal = null;
    const result = await createTimeEntry(timeEntryInput());
    expect(result.ok).toBe(true);
    expect(inserted).toHaveLength(1);
  });
});
