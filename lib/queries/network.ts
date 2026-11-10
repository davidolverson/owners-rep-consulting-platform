import { and, asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { networkEntries } from "@/lib/db/schema/network";
import { isNetworkKey, type NetworkKey } from "@/lib/network";

/**
 * What a public network surface is allowed to see.
 *
 * An explicit projection, the same rule `/i/[token]` follows: the admin-only
 * columns on this table are `price_source_note` and `media_rights_note`, and
 * both are records about somebody else's business that exist so a decision can
 * be audited, not published. `select()` would ship them into the RSC payload
 * of the homepage.
 */
export type PublicNetworkEntry = {
  key: NetworkKey;
  title: string;
  eyebrow: string;
  relationshipLabel: string;
  summary: string;
  locationLabel: string | null;
  externalUrl: string;
  primaryCtaLabel: string;
  secondaryCtaEnabled: boolean;
  /** Null unless the price is confirmed AND unexpired. See below. */
  priceLabel: string | null;
  priceQualification: string | null;
  imageKey: string | null;
  imageAlt: string | null;
  disclosure: string | null;
  featured: boolean;
};

/**
 * Whether a stored price may be shown right now.
 *
 * Three conditions, all required. The figure came from a sales relationship
 * rather than a document, so it publishes only while a named person's
 * confirmation stands and only until the date they said it was good through.
 * An expired price does not fail the row - it silently stops being rendered,
 * which is the correct behaviour for a card that is still a useful doorway
 * without a number on it.
 *
 * `now` is a parameter so the expiry rule is testable without freezing clocks.
 */
export function priceIsPublishable(
  row: {
    priceLabel: string | null;
    priceQualification: string | null;
    priceConfirmedAt: Date | null;
    priceConfirmedBy: string | null;
    priceValidThrough: Date | null;
  },
  now: Date = new Date(),
): boolean {
  if (!row.priceLabel || !row.priceQualification) return false;
  if (!row.priceConfirmedAt || !row.priceConfirmedBy) return false;
  if (
    row.priceValidThrough &&
    row.priceValidThrough.getTime() < now.getTime()
  ) {
    return false;
  }
  return true;
}

const publicColumns = {
  key: networkEntries.key,
  title: networkEntries.title,
  eyebrow: networkEntries.eyebrow,
  relationshipLabel: networkEntries.relationshipLabel,
  summary: networkEntries.summary,
  locationLabel: networkEntries.locationLabel,
  externalUrl: networkEntries.externalUrl,
  primaryCtaLabel: networkEntries.primaryCtaLabel,
  secondaryCtaEnabled: networkEntries.secondaryCtaEnabled,
  priceLabel: networkEntries.priceLabel,
  priceQualification: networkEntries.priceQualification,
  priceConfirmedAt: networkEntries.priceConfirmedAt,
  priceConfirmedBy: networkEntries.priceConfirmedBy,
  priceValidThrough: networkEntries.priceValidThrough,
  imageKey: networkEntries.imageKey,
  imageAlt: networkEntries.imageAlt,
  disclosure: networkEntries.disclosure,
  featured: networkEntries.featured,
};

/**
 * Published entries in owner order.
 *
 * ONE read for every network surface on a page. The homepage renders the
 * featured card and the grid from the same array on purpose: two reads can
 * disagree inside a single render, and "the featured card says one thing and
 * the grid below it says another" is the kind of defect nobody reproduces.
 *
 * Defensive, like getPublishedTestimonials: a deploy that lands before its
 * migration returns [] and the section does not render, rather than
 * white-screening the homepage.
 */
export async function getPublishedNetworkEntries(
  now: Date = new Date(),
): Promise<PublicNetworkEntry[]> {
  try {
    const rows = await db
      .select(publicColumns)
      .from(networkEntries)
      .where(eq(networkEntries.published, true))
      // createdAt is the tie-break so equal display_order values still render
      // in a stable sequence rather than whatever the planner returns.
      .orderBy(asc(networkEntries.displayOrder), asc(networkEntries.createdAt));

    return rows
      .filter((r) => isNetworkKey(r.key))
      .map((r) => {
        const showPrice = priceIsPublishable(r, now);
        return {
          key: r.key as NetworkKey,
          title: r.title,
          eyebrow: r.eyebrow,
          relationshipLabel: r.relationshipLabel,
          summary: r.summary,
          locationLabel: r.locationLabel,
          externalUrl: r.externalUrl,
          primaryCtaLabel: r.primaryCtaLabel,
          secondaryCtaEnabled: r.secondaryCtaEnabled,
          priceLabel: showPrice ? r.priceLabel : null,
          priceQualification: showPrice ? r.priceQualification : null,
          imageKey: r.imageKey,
          imageAlt: r.imageAlt,
          disclosure: r.disclosure,
          featured: r.featured,
        };
      });
  } catch (err) {
    console.error("[getPublishedNetworkEntries] failed", err);
    return [];
  }
}

/**
 * Whether this key names a destination that is published RIGHT NOW.
 *
 * The public intake calls this before storing a lead's interest. The key
 * arrives from a query string, and the locked-key list alone would let
 * somebody raise interest in a destination that is still a draft - which is
 * how an unpublished business relationship ends up in an email to Alex.
 */
export async function isPublishedNetworkKey(key: string): Promise<boolean> {
  if (!isNetworkKey(key)) return false;
  try {
    const [row] = await db
      .select({ key: networkEntries.key })
      .from(networkEntries)
      .where(
        and(eq(networkEntries.key, key), eq(networkEntries.published, true)),
      )
      .limit(1);
    return !!row;
  } catch (err) {
    console.error("[isPublishedNetworkKey] failed", err);
    return false;
  }
}

/** Every row, drafts included. Admin only. */
export async function listNetworkEntries() {
  try {
    return await db
      .select()
      .from(networkEntries)
      .orderBy(asc(networkEntries.displayOrder), asc(networkEntries.createdAt));
  } catch (err) {
    console.error("[listNetworkEntries] failed", err);
    return [];
  }
}

export async function getNetworkEntry(id: string) {
  try {
    const [row] = await db
      .select()
      .from(networkEntries)
      .where(eq(networkEntries.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getNetworkEntry] failed", err);
    return null;
  }
}
