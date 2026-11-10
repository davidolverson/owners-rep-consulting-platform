/**
 * In-memory sliding-window rate limiter. Process-local — resets on every
 * deploy and on container restart.
 *
 * Use as a guard at the top of server actions or API routes:
 *
 *   const { allowed, retryAfterMs } = checkRate(`lead:${ip}`, { max: 3, windowMs: 600_000 });
 *   if (!allowed) return { ok: false, error: "Slow down." };
 *
 * ⛔ THIS IS CORRECT ONLY ON A SINGLE APPLICATION REPLICA. See SEC-002
 * (REVIEW-NOTE).
 *
 * Production was inspected and runs exactly one container, so the assumption
 * holds today and this limiter is effective. It is written down here, and
 * asserted by `assertSingleReplicaTopology`, because the assumption used to live
 * only in a comment - and a second comment elsewhere in the codebase asserted
 * the opposite, which is how nobody noticed which one was true.
 *
 * The failure mode if the app is ever scaled out: buckets are per-process, so N
 * replicas multiply every effective ceiling by N. Nothing about the scaling
 * action would surface that. It matters most for the 60-per-5-minute shields on
 * `/i/[token]` and `/b/[token]`, the TWO unauthenticated surfaces that read
 * client data.
 *
 * ⛔ This used to say `/i/[token]` was "the ONE unauthenticated surface that
 * reads client data". It was not: `/b/[token]` renders a name, email, phone,
 * project location and the client's own topic text, and it carried no rate
 * control at all until 2026-08-12. Both are shielded at the same ceiling now,
 * and `tests/public-token-surfaces.test.ts` keeps them from drifting apart -
 * the drift was invisible precisely because a comment asserted there was only
 * one of them.
 *
 * ⛔ Do not "fix" this by reaching for Redis. A shared store is only warranted
 * when the deployment plan actually calls for multiple replicas; until then it
 * is infrastructure to run, secure and back up for a scenario that does not
 * exist. The requirement is that scaling CANNOT happen silently, which is what
 * the assertion below provides.
 */

/**
 * Whether a rate-limit store shared across processes is wired up. Hardcoded
 * `false` deliberately: this is a fact about the deployment, and it should be
 * flipped in the same change that introduces a shared store, never before.
 */
export const SHARED_RATE_LIMIT_STORE_AVAILABLE = false;

/**
 * Release/deployment topology gate for SEC-002.
 *
 * Throws when the deployment declares more application replicas than this
 * limiter can be correct for. Intended for preflight and CI, not for the request
 * path: failing individual requests would take the public site down over a
 * configuration problem, which is a worse outcome than the weakened limit it is
 * trying to prevent. The point is that scaling out has to trip something.
 */
export function assertSingleReplicaTopology(replicaCount: number): void {
  if (!Number.isFinite(replicaCount) || replicaCount < 1) {
    throw new Error(
      `Rate-limit topology check received an invalid replica count (${replicaCount}). ` +
        `Refusing to interpret it, because guessing here would defeat the check.`,
    );
  }
  if (replicaCount > 1 && !SHARED_RATE_LIMIT_STORE_AVAILABLE) {
    throw new Error(
      `Rate limiting is process-local and this deployment declares ${replicaCount} replicas. ` +
        `Every rate limit would be effectively multiplied by ${replicaCount}, including the ` +
        `probe shield on the public invoice route. Wire a shared store and set ` +
        `SHARED_RATE_LIMIT_STORE_AVAILABLE before scaling out. See SEC-002.`,
    );
  }
}

type Entry = { hits: number[]; firstSeenAt: number };

const buckets = new Map<string, Entry>();

// Janitor — keep memory bounded. Runs once every 5 min via lazy invocation
// on each checkRate call.
let lastSweep = 0;
function sweep(now: number) {
  if (now - lastSweep < 300_000) return;
  lastSweep = now;
  for (const [key, entry] of buckets) {
    // Drop buckets with no hits in the last hour.
    const fresh = entry.hits.filter((t) => now - t < 3_600_000);
    if (fresh.length === 0) buckets.delete(key);
    else entry.hits = fresh;
  }
}

export type RateLimitOptions = {
  max: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterMs: number;
  hitsInWindow: number;
};

export function checkRate(
  key: string,
  { max, windowMs }: RateLimitOptions,
): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const entry = buckets.get(key) ?? { hits: [], firstSeenAt: now };
  // Drop hits outside the window
  entry.hits = entry.hits.filter((t) => now - t < windowMs);

  if (entry.hits.length >= max) {
    const oldest = entry.hits[0]!;
    return {
      allowed: false,
      retryAfterMs: Math.max(0, windowMs - (now - oldest)),
      hitsInWindow: entry.hits.length,
    };
  }

  entry.hits.push(now);
  buckets.set(key, entry);
  return { allowed: true, retryAfterMs: 0, hitsInWindow: entry.hits.length };
}
