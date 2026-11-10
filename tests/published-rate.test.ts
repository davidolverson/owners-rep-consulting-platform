import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The seam between the database and the published copy.
 *
 * tests/consulting.test.ts proves the copy is a pure function of a
 * PublishedRate. This proves the PublishedRate is a function of the row Alex
 * writes from /admin/settings - which is the half that was missing when the
 * marketing pages served a constant while the invoicing engine served the row.
 *
 * It also pins the three-way distinction the gateway makes between a live
 * value, a never-set value, and a value it could not read at all. Those used
 * to be one bare number, which is how a database outage could have priced an
 * engagement.
 *
 * lib/db is mocked because these tests must not need a live Postgres. The stub
 * mirrors the chains the queries use: select().from().where().limit() and
 * select().from().where().orderBy().limit().
 */

let settingsRows: { hourlyRateCents: number | null }[] = [];
let changeRows: unknown[] = [];
let settingsThrows = false;
let historyThrows = false;

vi.mock("@/lib/db", () => {
  const chain = {
    // select().from().where().limit() - the settings row.
    limit: async () => {
      if (settingsThrows) throw new Error("connection refused");
      return settingsRows;
    },
    // select().from().where().orderBy().limit() - the change history.
    orderBy: () => ({
      limit: async () => {
        if (historyThrows) throw new Error("relation does not exist");
        return changeRows;
      },
    }),
  };
  return {
    db: { select: () => ({ from: () => ({ where: () => chain }) }) },
  };
});

/** A recorded rate change, shaped like the row the query returns. */
function change(newValueCents: number) {
  return {
    id: "x",
    settingKey: "hourly_rate_cents",
    oldValueCents: 35_000,
    newValueCents,
    actorUserId: "u1",
    actorEmail: "owner@example.com",
    effectiveAt: new Date("2026-08-07T15:00:00Z"),
    createdAt: new Date("2026-08-07T15:00:00Z"),
  };
}

const { getLastRateChange, getPublishedRate, readPublishedRate } = await import(
  "@/lib/queries/settings"
);
const { buildRatesPage, buildRateSheet } = await import(
  "@/lib/consulting-terms"
);
const { buildConsultingHub } = await import("@/lib/consulting");
const { DEFAULT_HOURLY_RATE_CENTS } = await import("@/lib/invoicing/settings");

beforeEach(() => {
  settingsRows = [];
  changeRows = [];
  settingsThrows = false;
  historyThrows = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the published-rate gateway", () => {
  it("publishes the rate stored in the settings row", async () => {
    settingsRows = [{ hourlyRateCents: 42_500 }];
    const reading = await readPublishedRate();
    expect(reading.source).toBe("live");
    expect(reading.isConfirmed).toBe(true);
    expect(reading.rate.cents).toBe(42_500);
    expect(reading.rate.display).toBe("$425.00");
    expect(reading.rate.schemaPrice).toBe("425.00");
  });

  it("carries that stored rate all the way into the published copy", async () => {
    settingsRows = [{ hourlyRateCents: 42_500 }];
    const rate = await getPublishedRate();

    // The three surfaces that quote a price in three different registers.
    expect(buildRatesPage(rate).h1).toBe("FOUR TWENTY-FIVE");
    expect(buildRateSheet(rate).find((r) => r.term === "RATE")?.value).toBe(
      "$425.00 / HR",
    );
    expect(buildConsultingHub(rate).ratePanel.lines[0]).toBe(
      "$425.00 an hour, flat",
    );
    expect(buildRatesPage(rate).metaDescription).toContain("$425.00");
  });

  /**
   * "Never overridden" is NOT a degraded read. The row was there, nobody has
   * changed the rate, so the coded baseline is the approved rate and pricing
   * from it is correct.
   */
  it("treats a never-set rate as confirmed, not as a fallback", async () => {
    settingsRows = [{ hourlyRateCents: null }];
    const reading = await readPublishedRate();
    expect(reading.rate.cents).toBe(DEFAULT_HOURLY_RATE_CENTS);
    expect(reading.source).toBe("default");
    expect(reading.isConfirmed).toBe(true);
  });

  it("treats a missing settings row the same way", async () => {
    settingsRows = [];
    const reading = await readPublishedRate();
    expect(reading.rate.cents).toBe(DEFAULT_HOURLY_RATE_CENTS);
    expect(reading.source).toBe("default");
    expect(reading.isConfirmed).toBe(true);
  });

  /**
   * A database outage must serve a real price to a marketing page rather than
   * a blank one - but it must say so, because this is the only case where the
   * number cannot be shown to match what Alex last approved.
   */
  it("marks a failed read UNCONFIRMED while still serving a renderable price", async () => {
    settingsThrows = true;
    const reading = await readPublishedRate();
    expect(reading.rate.cents).toBe(DEFAULT_HOURLY_RATE_CENTS);
    expect(reading.rate.display).toBe("$350.00");
    expect(reading.source).toBe("unavailable");
    expect(reading.isConfirmed).toBe(false);
  });

  it("never reports a confirmed reading it cannot substantiate", async () => {
    for (const rows of [[{ hourlyRateCents: 42_500 }], [{ hourlyRateCents: null }], []]) {
      settingsRows = rows;
      expect((await readPublishedRate()).isConfirmed).toBe(true);
    }
    settingsThrows = true;
    expect((await readPublishedRate()).isConfirmed).toBe(false);
  });
});

describe("rate-change attribution readback", () => {
  it("reports the most recent recorded change", async () => {
    changeRows = [change(42_500)];
    const last = await getLastRateChange();
    expect(last?.oldValueCents).toBe(35_000);
    expect(last?.newValueCents).toBe(42_500);
    expect(last?.actorEmail).toBe("owner@example.com");
  });

  it("returns null before any change is recorded", async () => {
    changeRows = [];
    expect(await getLastRateChange()).toBeNull();
  });

  it("degrades to null rather than throwing on the admin page", async () => {
    historyThrows = true;
    expect(await getLastRateChange()).toBeNull();
  });
});

/**
 * THE ASSUMPTION THIS BLOCK EXISTS TO KILL.
 *
 * "The live value is absent, so nobody ever set it, so the coded baseline is
 * approved" holds only while nobody has ever set it. Once a rate HAS been
 * approved, an absent live value means the record of an approved price is gone
 * - dropped, nulled, or restored from a backup that predates it. Treating that
 * as a confirmed baseline silently reverts an approved price and calls the
 * result authoritative. The audit history is what tells the two apart.
 */
describe("an absent live rate after a prior change", () => {
  it("is INCONSISTENT and unconfirmed, not a confirmed baseline", async () => {
    settingsRows = [{ hourlyRateCents: null }];
    changeRows = [change(42_500)];

    const reading = await readPublishedRate();
    expect(reading.source).toBe("inconsistent");
    expect(reading.isConfirmed).toBe(false);
  });

  it("serves the last approved value, not the coded baseline", async () => {
    settingsRows = [{ hourlyRateCents: null }];
    changeRows = [change(42_500)];

    // Reverting a client-facing price to $350 because a row went missing is
    // worse than showing the last number that was actually approved.
    const reading = await readPublishedRate();
    expect(reading.rate.cents).toBe(42_500);
    expect(reading.rate.cents).not.toBe(DEFAULT_HOURLY_RATE_CENTS);
  });

  it("applies when the whole settings row is missing too", async () => {
    settingsRows = [];
    changeRows = [change(42_500)];

    const reading = await readPublishedRate();
    expect(reading.source).toBe("inconsistent");
    expect(reading.isConfirmed).toBe(false);
  });

  /**
   * Not knowing is not the same as knowing there is nothing. If the history
   * cannot be read while the live value is absent, an innocent never-set and a
   * lost approval look identical, so we claim neither.
   */
  it("is UNVERIFIABLE when the history cannot be read", async () => {
    settingsRows = [{ hourlyRateCents: null }];
    historyThrows = true;

    const reading = await readPublishedRate();
    expect(reading.source).toBe("unverifiable");
    expect(reading.isConfirmed).toBe(false);
    expect(reading.rate.cents).toBe(DEFAULT_HOURLY_RATE_CENTS);
  });

  it("does not consult the history when the live value is present", async () => {
    // A healthy read must not be downgraded by an unhealthy audit table.
    settingsRows = [{ hourlyRateCents: 42_500 }];
    historyThrows = true;

    const reading = await readPublishedRate();
    expect(reading.source).toBe("live");
    expect(reading.isConfirmed).toBe(true);
  });
});

describe("every rate state, in one table", () => {
  const cases = [
    {
      name: "live value present",
      settings: [{ hourlyRateCents: 42_500 }],
      history: [] as unknown[],
      settingsFails: false,
      historyFails: false,
      source: "live",
      confirmed: true,
    },
    {
      name: "no live value, no history",
      settings: [{ hourlyRateCents: null }],
      history: [] as unknown[],
      settingsFails: false,
      historyFails: false,
      source: "default",
      confirmed: true,
    },
    {
      name: "no live value, history exists",
      settings: [{ hourlyRateCents: null }],
      history: [change(42_500)] as unknown[],
      settingsFails: false,
      historyFails: false,
      source: "inconsistent",
      confirmed: false,
    },
    {
      name: "no live value, history unreadable",
      settings: [{ hourlyRateCents: null }],
      history: [] as unknown[],
      settingsFails: false,
      historyFails: true,
      source: "unverifiable",
      confirmed: false,
    },
    {
      name: "settings unreadable",
      settings: [] as { hourlyRateCents: number | null }[],
      history: [] as unknown[],
      settingsFails: true,
      historyFails: false,
      source: "unavailable",
      confirmed: false,
    },
  ];

  it.each(cases)("$name -> $source", async (c) => {
    settingsRows = c.settings;
    changeRows = c.history;
    settingsThrows = c.settingsFails;
    historyThrows = c.historyFails;

    const reading = await readPublishedRate();
    expect(reading.source).toBe(c.source);
    expect(reading.isConfirmed).toBe(c.confirmed);
    // Whatever else is true, no surface should have to render a null price.
    expect(reading.rate.display).toMatch(/^\$[\d,]+\.\d{2}$/);
  });

  it("confirms exactly two of the five states", () => {
    const confirmed = cases.filter((c) => c.confirmed).map((c) => c.source);
    expect(confirmed).toEqual(["live", "default"]);
  });
});
