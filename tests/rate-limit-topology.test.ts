import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  SHARED_RATE_LIMIT_STORE_AVAILABLE,
  assertSingleReplicaTopology,
  checkRate,
} from "@/lib/rate-limit";

/**
 * Guards SEC-002 (REVIEW-NOTE).
 *
 * Two load-bearing comments disagreed about whether production runs one
 * container or several. Production was inspected: exactly one. So the
 * process-local rate limiter is effective, and the advisory-lock rationale that
 * claimed otherwise was the false statement.
 *
 * The risk this guards is not today's topology - it is that scaling out would
 * silently multiply every rate limit by the replica count, including the only
 * shield on the public invoice route, with nothing to trip.
 */

const REPO_ROOT = join(__dirname, "..");

describe("rate-limit topology gate", () => {
  it("permits the topology production actually runs", () => {
    expect(() => assertSingleReplicaTopology(1)).not.toThrow();
  });

  it("refuses to scale out while the limiter is process-local", () => {
    expect(() => assertSingleReplicaTopology(2)).toThrow(/process-local/i);
    expect(() => assertSingleReplicaTopology(8)).toThrow(/8 replicas/);
  });

  it("names the consequence, not just the rule", () => {
    // An error that says "not allowed" teaches nothing. Whoever hits this is
    // mid-scaling and needs to know what breaks and what unblocks it.
    let message = "";
    try {
      assertSingleReplicaTopology(3);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/multiplied/i);
    expect(message).toMatch(/invoice/i);
    expect(message).toMatch(/shared store/i);
  });

  it("refuses a nonsense replica count rather than guessing", () => {
    // Fail closed on unreadable input, matching the authority and jurisdiction
    // gates. Defaulting to 1 here would make a misconfiguration look safe.
    expect(() => assertSingleReplicaTopology(0)).toThrow(/invalid replica count/i);
    expect(() => assertSingleReplicaTopology(Number.NaN)).toThrow(
      /invalid replica count/i,
    );
  });

  it("has not quietly gained a shared store without the gate being updated", () => {
    // If someone wires Redis, this flips and the assertion above stops firing.
    // That is intended - but it must be a deliberate edit, so it is asserted.
    expect(SHARED_RATE_LIMIT_STORE_AVAILABLE).toBe(false);
  });

  it("still actually limits", () => {
    // Guard against a refactor that documents the topology beautifully and
    // breaks the limiter. Unique key so this test cannot collide with another.
    const key = `topology-test:${process.hrtime.bigint()}`;
    const opts = { max: 2, windowMs: 60_000 };
    expect(checkRate(key, opts).allowed).toBe(true);
    expect(checkRate(key, opts).allowed).toBe(true);
    expect(checkRate(key, opts).allowed).toBe(false);
  });

  it("still takes the advisory lock, which is the part that must not regress", () => {
    // DELIBERATELY NOT ASSERTED: the wording of the comment that carried the
    // false topology claim.
    //
    // The first version of this test asserted the false sentence was gone. It
    // failed - because the CORRECTION quotes the claim in order to correct it.
    // That is the same trap this repository has now hit three times: a guard
    // that trips on its own explanation, which teaches the next person to
    // delete the explanation. Prose is not a safe assertion target.
    //
    // What is worth guarding is the MECHANISM: the lock must still be taken,
    // before the read, inside the transaction. That is asserted here, and the
    // topology assumption itself is asserted by the gate tests above.
    const source = readFileSync(join(REPO_ROOT, "lib", "rate-change.ts"), "utf8");

    expect(source).toContain("pg_advisory_xact_lock");

    // Order matters: the lock is worthless if it is taken after the read it is
    // meant to serialise.
    const lockAt = source.indexOf("pg_advisory_xact_lock");
    const readAt = source.indexOf("siteSettings.hourlyRateCents");
    expect(lockAt).toBeGreaterThan(-1);
    expect(readAt).toBeGreaterThan(-1);
    expect(lockAt).toBeLessThan(readAt);
  });
});
