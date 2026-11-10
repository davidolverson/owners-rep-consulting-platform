import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  HOURLY_RATE_SETTING_KEY,
  siteSettingChanges,
  siteSettings,
} from "@/lib/db/schema/content";

const SETTINGS_ROW_ID = "singleton";

/**
 * The advisory-lock key for the published rate.
 *
 * hashtext() of a fixed string, so every process computes the same bigint
 * without anyone storing one. pg_advisory_xact_lock scopes it to the
 * transaction, so it is released on commit OR rollback with no unlock call to
 * forget and no way to wedge the next writer by throwing.
 */
const RATE_LOCK_KEY = sql`hashtext('acme:published_hourly_rate')`;

export type RateChangeActor = { userId: string; userEmail: string };

export type AppliedRateChange = {
  oldValueCents: number | null;
  newValueCents: number;
  effectiveAt: Date;
};

/**
 * Persist a rate change and its audit record, atomically and serially.
 *
 * WHY THIS IS NOT INSIDE THE SERVER ACTION
 * It was. The action is the wrong place to reach for from a test: it wants a
 * Better Auth session and a request context, so proving the concurrency
 * behaviour through it would mean proving it against a mock, which is exactly
 * where a concurrency bug hides. Split out, this runs against a real Postgres
 * in CI with real concurrent connections.
 *
 * The action still owns authorization and validation. Nothing here checks who
 * you are - call it only after checkCommercialAuthority() has said yes.
 *
 * WHY THE LOCK COMES FIRST
 * Everything below is read-then-write: it reads the value being replaced so the
 * audit row can record it. Two of these interleave without the lock, both read
 * $350, and both write an audit row claiming to have replaced $350 - so the
 * history says $350 -> $400 and $350 -> $425 when what actually happened was
 * $350 -> $400 -> $425. The audit trail is the evidence; an audit trail that
 * records a predecessor that was already gone is worse than none.
 *
 * A process-level mutex would not do this, and the reason is NOT the one this
 * comment used to give. It claimed production runs more than one container.
 * That was false - production was inspected and runs exactly one (SEC-002,
 * REVIEW-NOTE). The lock is still right, on the correct
 * grounds:
 *
 *   - Concurrency is not the same as multi-process. A single Node process serves
 *     requests concurrently, so two rate changes can interleave inside ONE
 *     container and both read the same prior value.
 *   - The invariant being protected is a database invariant - the setting and
 *     its audit row must agree about what the predecessor was. Guarding a
 *     database invariant with in-memory state means the guard and the thing
 *     guarded can be restarted independently.
 *   - It stays correct if the topology ever changes, without needing anyone to
 *     notice that it depended on the topology.
 *
 * ⛔ Do not remove this lock on the grounds that production is single-container.
 * The single-container fact is what makes the PROCESS-LOCAL RATE LIMITER
 * acceptable; it is not what makes this lock unnecessary. Those are different
 * questions and conflating them is what produced the contradictory comments.
 */
export async function applyRateChange(
  newValueCents: number,
  actor: RateChangeActor,
): Promise<AppliedRateChange> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${RATE_LOCK_KEY})`);

    const [prior] = await tx
      .select({ hourlyRateCents: siteSettings.hourlyRateCents })
      .from(siteSettings)
      .where(eq(siteSettings.id, SETTINGS_ROW_ID))
      .limit(1);

    const oldValueCents = prior?.hourlyRateCents ?? null;
    const effectiveAt = new Date();

    await tx
      .insert(siteSettings)
      .values({ id: SETTINGS_ROW_ID, hourlyRateCents: newValueCents })
      .onConflictDoUpdate({
        target: siteSettings.id,
        set: { hourlyRateCents: newValueCents, updatedAt: effectiveAt },
      });

    await tx.insert(siteSettingChanges).values({
      settingKey: HOURLY_RATE_SETTING_KEY,
      oldValueCents,
      newValueCents,
      actorUserId: actor.userId,
      actorEmail: actor.userEmail,
      effectiveAt,
    });

    return { oldValueCents, newValueCents, effectiveAt };
  });
}
