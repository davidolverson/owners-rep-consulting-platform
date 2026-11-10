import { db } from "@/lib/db";
import { siteMedia } from "@/lib/db/schema/content";
import { eq } from "drizzle-orm";

/**
 * The set of media keys that currently have an owner upload. Cheap (keys only),
 * defensive (empty set if the table doesn't exist yet) so public pages never
 * white-screen before the migration runs.
 */
export async function getOverriddenMediaKeys(): Promise<Set<string>> {
  try {
    const rows = await db.select({ key: siteMedia.key }).from(siteMedia);
    return new Set(rows.map((r) => r.key));
  } catch (err) {
    console.error("[getOverriddenMediaKeys] failed", err);
    return new Set();
  }
}

/**
 * key -> updatedAt epoch ms, for the admin (used as a cache-buster so a fresh
 * upload shows immediately). Defensive -> empty map.
 */
export async function getMediaIndex(): Promise<Map<string, number>> {
  try {
    const rows = await db
      .select({ key: siteMedia.key, updatedAt: siteMedia.updatedAt })
      .from(siteMedia);
    return new Map(rows.map((r) => [r.key, r.updatedAt.getTime()]));
  } catch (err) {
    console.error("[getMediaIndex] failed", err);
    return new Map();
  }
}

/** Full media row (incl. bytes) for the serving route. */
export async function getMedia(key: string) {
  try {
    const [row] = await db
      .select()
      .from(siteMedia)
      .where(eq(siteMedia.key, key))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getMedia] failed", err);
    return null;
  }
}
