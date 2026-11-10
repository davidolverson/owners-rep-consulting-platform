import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The rate WRITE path.
 *
 * REVIEW-NOTE criterion 4 asks for four things together: authentication,
 * validation, successful persistence, and attributable evidence of actor, old
 * value, new value, and effective time. Criterion 5 adds that a failed write
 * leaves the prior value controlling. These are one transaction in the action,
 * so they are one test file here.
 *
 * The db stub records the calls rather than performing them, so the assertions
 * are about what the action DID, not about Postgres.
 */

type Recorded = {
  settingsValues: Record<string, unknown> | null;
  settingsSet: Record<string, unknown> | null;
  changeValues: Record<string, unknown> | null;
  transactionCommitted: boolean;
  /** True once the advisory lock has been requested. */
  lockTaken: boolean;
  /** Call order inside the transaction, to prove the lock comes first. */
  order: string[];
};

let recorded: Recorded;
let priorRows: { hourlyRateCents: number | null }[] = [];
let failOn: "none" | "settings" | "audit" = "none";
let session: { user: { id: string; email: string } } | null = null;
/** Granted throughout: authorization is covered by commercial-authority.test.ts. */
let hasAuthority = true;

vi.mock("@/lib/auth/session", () => ({
  requireSession: async () => {
    if (!session) throw new Error("Unauthorized");
    return session;
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/db", () => {
  const tx = {
    execute: async () => {
      recorded.lockTaken = true;
      recorded.order.push("lock");
    },
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            recorded.order.push("read");
            return priorRows;
          },
        }),
      }),
    }),
    insert: (table: { _: { name?: string } } & Record<string, unknown>) => {
      // Drizzle exposes the table name through a symbol-ish internal; the two
      // tables are told apart by which columns they carry instead.
      const isSettings = "hourlyRateCents" in table;
      return {
        values: (v: Record<string, unknown>) => {
          if (isSettings) {
            if (failOn === "settings") throw new Error("write failed");
            recorded.settingsValues = v;
            return {
              onConflictDoUpdate: async (arg: { set: Record<string, unknown> }) => {
                recorded.settingsSet = arg.set;
              },
            };
          }
          if (failOn === "audit") throw new Error("audit write failed");
          recorded.changeValues = v;
          return Promise.resolve();
        },
      };
    },
  };
  return {
    db: {
      // The commercial-authority grant lookup.
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => (hasAuthority ? [{ userId: session?.user.id }] : []),
          }),
        }),
      }),
      transaction: async (fn: (t: typeof tx) => Promise<void>) => {
        await fn(tx);
        recorded.transactionCommitted = true;
      },
    },
  };
});

const { updateHourlyRate } = await import("@/lib/actions/settings");
const { HOURLY_RATE_SETTING_KEY } = await import("@/lib/db/schema/content");

beforeEach(() => {
  recorded = {
    settingsValues: null,
    settingsSet: null,
    changeValues: null,
    transactionCommitted: false,
    lockTaken: false,
    order: [],
  };
  priorRows = [{ hourlyRateCents: 35_000 }];
  failOn = "none";
  hasAuthority = true;
  session = { user: { id: "user-1", email: "owner@example.com" } };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("rate change: authentication", () => {
  it("refuses an unauthenticated caller before touching the database", async () => {
    session = null;
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    expect(recorded.settingsValues).toBeNull();
    expect(recorded.changeValues).toBeNull();
  });
});

describe("rate change: validation", () => {
  it("rejects a third decimal place rather than rounding someone's money", async () => {
    const result = await updateHourlyRate({ hourlyRate: "350.005" });
    expect(result.ok).toBe(false);
    expect(recorded.transactionCommitted).toBe(false);
  });

  it("rejects a rate outside the sanity bounds", async () => {
    expect((await updateHourlyRate({ hourlyRate: "5000" })).ok).toBe(false);
    expect((await updateHourlyRate({ hourlyRate: "0.50" })).ok).toBe(false);
    expect(recorded.transactionCommitted).toBe(false);
  });

  it("rejects garbage without writing anything", async () => {
    expect((await updateHourlyRate({ hourlyRate: "free" })).ok).toBe(false);
    expect(recorded.settingsValues).toBeNull();
    expect(recorded.changeValues).toBeNull();
  });
});

describe("rate change: attribution", () => {
  it("records actor, old value, new value and effective time", async () => {
    const before = Date.now();
    const result = await updateHourlyRate({ hourlyRate: "425" });
    const after = Date.now();

    expect(result.ok).toBe(true);
    expect(recorded.changeValues).not.toBeNull();

    const change = recorded.changeValues as Record<string, unknown>;
    expect(change.settingKey).toBe(HOURLY_RATE_SETTING_KEY);
    expect(change.oldValueCents).toBe(35_000);
    expect(change.newValueCents).toBe(42_500);
    expect(change.actorUserId).toBe("user-1");
    expect(change.actorEmail).toBe("owner@example.com");

    const effectiveAt = change.effectiveAt as Date;
    expect(effectiveAt).toBeInstanceOf(Date);
    expect(effectiveAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(effectiveAt.getTime()).toBeLessThanOrEqual(after);
  });

  it("records a null old value the first time the rate is ever set", async () => {
    priorRows = [{ hourlyRateCents: null }];
    await updateHourlyRate({ hourlyRate: "425" });
    expect((recorded.changeValues as Record<string, unknown>).oldValueCents).toBeNull();
  });

  it("stamps the setting and its audit row with the same effective moment", async () => {
    await updateHourlyRate({ hourlyRate: "425" });
    const setAt = (recorded.settingsSet as Record<string, unknown>).updatedAt as Date;
    const effectiveAt = (recorded.changeValues as Record<string, unknown>)
      .effectiveAt as Date;
    expect(setAt.getTime()).toBe(effectiveAt.getTime());
  });

  it("writes the new value the operator actually asked for", async () => {
    await updateHourlyRate({ hourlyRate: "412.50" });
    expect((recorded.settingsValues as Record<string, unknown>).hourlyRateCents).toBe(
      41_250,
    );
    expect((recorded.changeValues as Record<string, unknown>).newValueCents).toBe(
      41_250,
    );
  });
});

describe("rate change: effective point", () => {
  /**
   * Both directions matter. A rate that moved with no audit row is a silent
   * price change; an audit row for a write that rolled back is a false record.
   * The action does both inside one transaction, so a throw on either side
   * aborts before the transaction is reported committed.
   */
  it("reports failure and commits nothing when the setting write fails", async () => {
    failOn = "settings";
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    expect(recorded.transactionCommitted).toBe(false);
    expect(recorded.changeValues).toBeNull();
  });

  it("aborts the whole change when the audit write fails", async () => {
    failOn = "audit";
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    expect(recorded.transactionCommitted).toBe(false);
  });

  it("tells the operator nothing changed, so they do not assume it did", async () => {
    failOn = "settings";
    const result = await updateHourlyRate({ hourlyRate: "425" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/nothing changed/i);
  });
});

/**
 * SERIALIZATION.
 *
 * The audit row records the value this write replaced. Two concurrent changes
 * both read the same prior value and both claim to have replaced it, so one of
 * them is recording history that never happened. The transaction takes a
 * Postgres advisory lock before reading, which makes read-then-write atomic
 * against other rate changes across processes - a container-local mutex would
 * not, and production runs more than one.
 *
 * This asserts the ordering. The behaviour under real concurrent connections is
 * proved against a live Postgres in tests/db/rate-concurrency.db-test.ts, which
 * runs in CI where a database exists.
 */
describe("rate change: serialization", () => {
  it("takes the advisory lock before reading the prior value", async () => {
    await updateHourlyRate({ hourlyRate: "425" });
    expect(recorded.lockTaken).toBe(true);
    expect(recorded.order[0]).toBe("lock");
    expect(recorded.order).toContain("read");
    expect(recorded.order.indexOf("lock")).toBeLessThan(
      recorded.order.indexOf("read"),
    );
  });

  it("takes the lock inside the transaction, so it releases with it", async () => {
    // A lock acquired outside the transaction would survive a rollback and
    // wedge every later rate change. pg_advisory_xact_lock cannot: it is
    // released on commit or rollback with no unlock call to forget.
    const src = await import("node:fs").then((fs) =>
      fs.readFileSync("lib/rate-change.ts", "utf8"),
    );
    expect(src).toContain("pg_advisory_xact_lock");
    expect(src).not.toContain("pg_advisory_lock(");
  });
});
