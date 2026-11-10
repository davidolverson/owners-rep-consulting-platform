"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { networkEntries } from "@/lib/db/schema/network";
import { checkDestinationUrl } from "@/lib/network";
import {
  networkEntryInputSchema,
  type NetworkEntryInput,
} from "@/lib/validators/network";

export type NetworkActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/**
 * Postgres constraint violations, translated.
 *
 * The one-published-featured rule is a unique index (lib/db/schema/network.ts),
 * so a collision arrives here as a driver error rather than as a validation
 * result. Translating it is the difference between "another entry is already
 * the featured one" and "Couldn't save. Try again."
 */
const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";

function dbErrorMessage(err: unknown): string | null {
  if (typeof err !== "object" || err === null) return null;
  const e = err as {
    code?: string;
    constraint_name?: string;
    constraint?: string;
  };
  const constraint = e.constraint_name ?? e.constraint ?? "";
  if (e.code === UNIQUE_VIOLATION) {
    if (constraint.includes("one_featured")) {
      return "Another published entry is already the featured one. Unfeature that one first.";
    }
    if (constraint.includes("key_idx")) {
      return "That destination already has an entry.";
    }
    return "That value is already used by another entry.";
  }
  if (e.code === CHECK_VIOLATION) {
    return `The database rejected this record (${constraint || "constraint"}). Check the price, confirmation, and image fields.`;
  }
  return null;
}

function fieldErrorsFrom(error: z.ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path[0]?.toString() ?? "_form";
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return fieldErrors;
}

function revalidate() {
  revalidatePath("/");
  revalidatePath("/network");
  revalidatePath("/admin/network");
}

/**
 * Form values to stored columns.
 *
 * Two things are deliberately NOT taken from the form:
 *
 *   the confirming actor, stamped from the session, so a price confirmation
 *   always names the person who actually ticked it;
 *
 *   the URL, re-normalised through the host allowlist rather than stored as
 *   typed, so what is saved is what was checked.
 */
function toRow(input: NetworkEntryInput, actorEmail: string) {
  const url = checkDestinationUrl(input.key, input.externalUrl);
  const priceLabel = input.priceLabel?.trim() ?? "";
  const hasPrice = priceLabel.length > 0;
  const confirmed = hasPrice && input.priceConfirmed;
  const imageKey = input.imageKey?.trim() ?? "";
  const hasImage = imageKey.length > 0;

  return {
    key: input.key,
    title: input.title,
    eyebrow: input.eyebrow,
    relationshipLabel: input.relationshipLabel,
    summary: input.summary,
    locationLabel: input.locationLabel?.trim() || null,
    externalUrl: url.ok ? url.normalized : input.externalUrl,
    primaryCtaLabel: input.primaryCtaLabel,
    secondaryCtaEnabled: input.secondaryCtaEnabled,
    priceLabel: hasPrice ? priceLabel : null,
    priceQualification: hasPrice
      ? (input.priceQualification?.trim() ?? null)
      : null,
    priceSourceNote: hasPrice ? (input.priceSourceNote?.trim() ?? null) : null,
    priceValidThrough: input.priceValidThrough?.trim()
      ? new Date(`${input.priceValidThrough}T23:59:59Z`)
      : null,
    // Paired, always. Half a confirmation is not a record: the database
    // rejects it, and this is the code path that would otherwise produce one.
    priceConfirmedAt: confirmed ? new Date() : null,
    priceConfirmedBy: confirmed ? actorEmail : null,
    imageKey: hasImage ? imageKey : null,
    imageAlt: hasImage ? (input.imageAlt?.trim() ?? null) : null,
    mediaRightsNote: hasImage ? (input.mediaRightsNote?.trim() ?? null) : null,
    disclosure: input.disclosure?.trim() || null,
    displayOrder: input.displayOrder,
    featured: input.featured,
    published: input.published,
  };
}

export async function createNetworkEntry(
  input: NetworkEntryInput,
): Promise<NetworkActionResult> {
  const session = await requireSession();
  const parsed = networkEntryInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  try {
    const [row] = await db
      .insert(networkEntries)
      .values(toRow(parsed.data, session.user.email))
      .returning({ id: networkEntries.id });
    revalidate();
    return { ok: true, id: row!.id };
  } catch (err) {
    const known = dbErrorMessage(err);
    if (known) return { ok: false, error: known };
    console.error("createNetworkEntry failed", err);
    return { ok: false, error: "Couldn't save. Try again." };
  }
}

export async function updateNetworkEntry(
  id: string,
  input: NetworkEntryInput,
): Promise<NetworkActionResult> {
  const session = await requireSession();
  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, error: "Invalid id." };
  }
  const parsed = networkEntryInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const row = toRow(parsed.data, session.user.email);

  /**
   * A re-save must not silently re-date an existing confirmation.
   *
   * If the price wording is unchanged and the box was already ticked, the
   * original confirmation stands. Otherwise editing an unrelated field would
   * move the confirmation date forward and make a stale figure look freshly
   * checked, which is the opposite of what the field is for. A CHANGED price
   * label always takes a fresh stamp, because it is a different claim.
   */
  try {
    const [prior] = await db
      .select({
        priceLabel: networkEntries.priceLabel,
        priceConfirmedAt: networkEntries.priceConfirmedAt,
        priceConfirmedBy: networkEntries.priceConfirmedBy,
      })
      .from(networkEntries)
      .where(eq(networkEntries.id, id))
      .limit(1);

    if (
      prior &&
      row.priceLabel &&
      prior.priceLabel === row.priceLabel &&
      row.priceConfirmedAt &&
      prior.priceConfirmedAt &&
      prior.priceConfirmedBy
    ) {
      row.priceConfirmedAt = prior.priceConfirmedAt;
      row.priceConfirmedBy = prior.priceConfirmedBy;
    }

    await db
      .update(networkEntries)
      .set({ ...row, updatedAt: new Date() })
      .where(eq(networkEntries.id, id));
    revalidate();
    return { ok: true, id };
  } catch (err) {
    const known = dbErrorMessage(err);
    if (known) return { ok: false, error: known };
    console.error("updateNetworkEntry failed", err);
    return { ok: false, error: "Couldn't update. Try again." };
  }
}

export async function deleteNetworkEntry(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    await db.delete(networkEntries).where(eq(networkEntries.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    console.error("deleteNetworkEntry failed", err);
    return { ok: false, error: "Couldn't delete. Try again." };
  }
}

export async function setNetworkEntryPublished(
  id: string,
  published: boolean,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    await db
      .update(networkEntries)
      .set({ published, updatedAt: new Date() })
      .where(eq(networkEntries.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    const known = dbErrorMessage(err);
    if (known) return { ok: false, error: known };
    console.error("setNetworkEntryPublished failed", err);
    return { ok: false, error: "Couldn't change publication. Try again." };
  }
}

/**
 * Move the featured slot to this entry, in ONE transaction.
 *
 * WHY THIS EXISTS RATHER THAN "JUST TICK THE BOX"
 * `network_entries_one_featured_idx` allows at most one row that is both
 * published and featured, which is the invariant that stops two giant hero
 * cards rendering. The honest consequence is that ticking `featured` on a
 * second entry FAILS while the first still holds the slot, so rotating the
 * feature meant: edit entry A, untick, save, edit entry B, tick, save - four
 * steps, and a window in between where the site has no featured card at all.
 *
 * ⛔ THE ORDER OF THE TWO STATEMENTS IS THE WHOLE TRICK. A unique index is
 * checked per statement, not deferred to commit, so clearing every other row
 * FIRST is what makes the promotion legal. Swap these two and the transaction
 * dies on the index it is trying to respect.
 *
 * Both run in one transaction so a failure halfway cannot leave the site with
 * nothing featured: either the slot moves or it never moved.
 */
export async function setNetworkEntryFeatured(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };

  try {
    await db.transaction(async (tx) => {
      // 1. Vacate the slot. `ne` rather than a blanket clear so the row we are
      //    about to promote is not needlessly rewritten.
      await tx
        .update(networkEntries)
        .set({ featured: false, updatedAt: new Date() })
        .where(and(eq(networkEntries.featured, true), ne(networkEntries.id, id)));

      // 2. Then take it.
      await tx
        .update(networkEntries)
        .set({ featured: true, updatedAt: new Date() })
        .where(eq(networkEntries.id, id));
    });
    revalidate();
    return { ok: true };
  } catch (err) {
    const known = dbErrorMessage(err);
    if (known) return { ok: false, error: known };
    console.error("setNetworkEntryFeatured failed", err);
    return { ok: false, error: "Couldn't change the featured entry. Try again." };
  }
}

export async function setNetworkEntryOrder(
  id: string,
  displayOrder: number,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  if (
    !Number.isInteger(displayOrder) ||
    displayOrder < 0 ||
    displayOrder > 9999
  ) {
    return { ok: false, error: "Order must be a whole number from 0 to 9999." };
  }
  try {
    await db
      .update(networkEntries)
      .set({ displayOrder, updatedAt: new Date() })
      .where(eq(networkEntries.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    console.error("setNetworkEntryOrder failed", err);
    return { ok: false, error: "Couldn't reorder. Try again." };
  }
}
