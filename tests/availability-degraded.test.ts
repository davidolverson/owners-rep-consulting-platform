import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Regression guard for DEGRADE-001 (REVIEW-NOTE).
 *
 * WHAT THE DEFECT WAS
 * /consulting/schedule took three separately-swallowing reads, each returning
 * `[]` on a database failure, and then rendered "Online scheduling is not
 * switched on yet" - a statement of fact about the business - from that empty
 * array. Measured against a real stopped container, a DB outage and a working
 * but empty database produced BYTE-IDENTICAL pages.
 *
 * WHAT THIS ASSERTS
 * That the two states are now distinguishable AT THE GATEWAY, which is the
 * layer the page reads. The page-level assertion is the `source` value it
 * branches on; a renderer test would be testing JSX, not the defect.
 *
 * The three-way distinction is the whole point, so all three states are
 * exercised - including `live`, because a guard that only checks the failure
 * paths is satisfied by a gateway that reports "unavailable" for everything.
 */

const selectMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    select: (...args: unknown[]) => selectMock(...args),
  },
}));

/** A drizzle-ish chain that resolves to `rows`, or rejects if `boom` is set. */
function chain(rows: unknown[], boom?: Error) {
  const p: Record<string, unknown> = {};
  for (const m of ["from", "where", "orderBy", "limit"]) {
    p[m] = () => p;
  }
  p.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
    boom ? Promise.resolve().then(() => rej(boom)) : Promise.resolve(rows).then(res);
  return p;
}

beforeEach(() => {
  selectMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const FROM = "2026-09-01";
const TO = "2026-11-30";

const ACTIVE_RULE = {
  weekday: 1,
  startMinute: 540,
  endMinute: 1020,
  active: true,
};
const INACTIVE_RULE = { ...ACTIVE_RULE, active: false };

describe("DEGRADE-001 readAvailability tells an outage from an empty calendar", () => {
  it("reports `live` when there is real availability", async () => {
    selectMock
      .mockReturnValueOnce(chain([ACTIVE_RULE]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const { readAvailability } = await import("@/lib/queries/scheduling");
    const r = await readAvailability(FROM, TO);
    expect(r.source).toBe("live");
    expect(r.isConfirmed).toBe(true);
    expect(r.rules).toHaveLength(1);
  });

  it("reports `none-configured` when the tables are readable and empty", async () => {
    selectMock
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const { readAvailability } = await import("@/lib/queries/scheduling");
    const r = await readAvailability(FROM, TO);
    expect(r.source).toBe("none-configured");
    // We DO know the answer here. That is what separates it from an outage.
    expect(r.isConfirmed).toBe(true);
  });

  it("an inactive rule is still `none-configured`, not `live`", async () => {
    selectMock
      .mockReturnValueOnce(chain([INACTIVE_RULE]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const { readAvailability } = await import("@/lib/queries/scheduling");
    expect((await readAvailability(FROM, TO)).source).toBe("none-configured");
  });

  it("reports `unavailable` when the database throws, and NEVER none-configured", async () => {
    const boom = new Error("ECONNREFUSED 127.0.0.1:5432");
    selectMock
      .mockReturnValueOnce(chain([], boom))
      .mockReturnValueOnce(chain([], boom))
      .mockReturnValueOnce(chain([], boom));
    const { readAvailability } = await import("@/lib/queries/scheduling");
    const r = await readAvailability(FROM, TO);
    expect(r.source).toBe("unavailable");
    expect(r.source).not.toBe("none-configured");
    // The load-bearing assertion: the caller is told it does not know.
    expect(r.isConfirmed).toBe(false);
  });

  it("one failing read out of three is still `unavailable`, not a partial answer", async () => {
    // A partial read is the nastier version: two tables answer, one does not,
    // and the page would happily conclude "nothing is open" from the half it
    // got. Promise.all rejects, so the gateway must report unavailable.
    selectMock
      .mockReturnValueOnce(chain([ACTIVE_RULE]))
      .mockReturnValueOnce(chain([], new Error("relation does not exist")))
      .mockReturnValueOnce(chain([]));
    const { readAvailability } = await import("@/lib/queries/scheduling");
    const r = await readAvailability(FROM, TO);
    expect(r.source).toBe("unavailable");
    expect(r.isConfirmed).toBe(false);
  });
});

describe("DEGRADE-001 the page cannot state 'not switched on yet' from a failed read", () => {
  it("the page branches on source, not on array emptiness", async () => {
    // Guards the SHAPE of the fix. If someone reverts the page to deriving
    // emptiness from the arrays, the false claim comes straight back and every
    // gateway test above still passes - that is exactly how this defect
    // survived the first time.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(
      "app/(marketing)/consulting/schedule/page.tsx",
      "utf8",
    );

    expect(src).toContain("readAvailability");
    expect(src).toContain('source === "unavailable"');
    // The old two-state derivation must be gone.
    expect(src).not.toMatch(/rules\.some\(\(r\)\s*=>\s*r\.active\)/);
    expect(src).not.toContain("getRuleInputs");

    // And the false sentence must be reachable ONLY from the configured branch.
    const falseClaim = "Online scheduling is not switched on yet";
    expect(src).toContain(falseClaim);
    const idx = src.indexOf(falseClaim);
    const guard = src.lastIndexOf("availabilityUnknown", idx);
    expect(guard).toBeGreaterThan(-1);
  });
});
