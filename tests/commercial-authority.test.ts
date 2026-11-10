import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Commercial authorization on the rate write path.
 *
 * The defect this covers: updateHourlyRate() gated on requireSession() alone,
 * so every admin account had identical power over the published price. This
 * site has two, and only one of them owns the business. Being signed in was
 * standing in for being allowed.
 *
 * Every negative case below asserts the SAME two things: the action refused,
 * and neither the setting nor the audit table was touched. A refusal that
 * still writes an audit row would be its own kind of lie.
 */

type Recorded = {
  settingsWritten: boolean;
  auditWritten: boolean;
  lockTaken: boolean;
};

let recorded: Recorded;
let session: { user: { id: string; email: string } } | null = null;
let grantedUserIds: string[] = [];
let grantLookupThrows = false;

vi.mock("@/lib/auth/session", () => ({
  requireSession: async () => {
    if (!session) throw new Error("Unauthorized");
    return session;
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/db", () => {
  const grantSelect = {
    from: () => ({
      where: () => ({
        limit: async () => {
          if (grantLookupThrows) throw new Error("relation does not exist");
          return grantedUserIds.includes(session?.user.id ?? "")
            ? [{ userId: session?.user.id }]
            : [];
        },
      }),
    }),
  };
  const tx = {
    execute: async () => {
      recorded.lockTaken = true;
    },
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [{ hourlyRateCents: 35_000 }] }),
      }),
    }),
    insert: (table: Record<string, unknown>) => ({
      values: () => {
        if ("hourlyRateCents" in table) {
          recorded.settingsWritten = true;
          return { onConflictDoUpdate: async () => {} };
        }
        recorded.auditWritten = true;
        return Promise.resolve();
      },
    }),
  };
  return {
    db: {
      select: () => grantSelect,
      transaction: async (fn: (t: typeof tx) => Promise<void>) => {
        await fn(tx);
      },
    },
  };
});

const { updateHourlyRate } = await import("@/lib/actions/settings");

beforeEach(() => {
  recorded = { settingsWritten: false, auditWritten: false, lockTaken: false };
  session = { user: { id: "alex", email: "owner@example.com" } };
  grantedUserIds = ["alex"];
  grantLookupThrows = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function nothingWasWritten() {
  expect(recorded.settingsWritten).toBe(false);
  expect(recorded.auditWritten).toBe(false);
}

describe("the Business Owner can change the rate", () => {
  it("writes the setting and the audit row", async () => {
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(true);
    expect(recorded.settingsWritten).toBe(true);
    expect(recorded.auditWritten).toBe(true);
  });
});

describe("an authenticated account without commercial authority cannot", () => {
  /**
   * The exact case that motivated this: the owner's platform account is a real,
   * fully authenticated admin. It runs the site. It does not set the price.
   */
  it("refuses the platform operator and writes nothing", async () => {
    session = { user: { id: "owner", email: "owner@example.com" } };
    grantedUserIds = ["alex"];

    const result = await updateHourlyRate({ hourlyRate: "425" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/business owner/i);
    nothingWasWritten();
  });

  it("creates no audit row for a rejected attempt", async () => {
    session = { user: { id: "owner", email: "owner@example.com" } };
    await updateHourlyRate({ hourlyRate: "425" });
    expect(recorded.auditWritten).toBe(false);
  });

  it("does not even open the transaction", async () => {
    session = { user: { id: "owner", email: "owner@example.com" } };
    await updateHourlyRate({ hourlyRate: "425" });
    expect(recorded.lockTaken).toBe(false);
  });

  it("refuses when nobody at all has been granted authority", async () => {
    grantedUserIds = [];
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    nothingWasWritten();
  });
});

describe("authorization failures deny rather than fall open", () => {
  it("refuses an unauthenticated caller", async () => {
    session = null;
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    nothingWasWritten();
  });

  /**
   * If the grant table cannot be read we do not know who is allowed, and a
   * price change is the wrong thing to wave through on the grounds that the
   * database was having a bad moment.
   */
  it("refuses when the grant table cannot be read", async () => {
    grantLookupThrows = true;
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/couldn't confirm/i);
    nothingWasWritten();
  });
});

describe("authorization runs before validation", () => {
  /**
   * An unauthorized caller should not be able to probe the validator for what
   * the bounds are. They get one answer: not yours to change.
   */
  it("does not leak field errors to an unauthorized caller", async () => {
    session = { user: { id: "owner", email: "owner@example.com" } };
    const result = await updateHourlyRate({ hourlyRate: "not-a-number" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors).toBeUndefined();
      expect(result.error).toMatch(/business owner/i);
    }
  });
});
