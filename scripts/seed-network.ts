/**
 * Seed the five connected-network entries.
 *
 * Run from a LOCAL shell against DATABASE_URL, never from inside the
 * container - same reason scripts/migrate.ts says so: concurrent container
 * boots would race each other.
 *
 *   DATABASE_URL=... npx tsx ./scripts/seed-network.ts
 *   DATABASE_URL=... npx tsx ./scripts/seed-network.ts --force-copy
 *
 * (package.json is not edited here on purpose. If a script entry is wanted
 * later, mirror db:migrate:
 *   "db:seed:network": "dotenv -e .env.local -- tsx ./scripts/seed-network.ts")
 *
 * ---------------------------------------------------------------------------
 * THE IDEMPOTENCY RULE
 * ---------------------------------------------------------------------------
 *
 * INSERT a key that is absent. DO NOTHING AT ALL to a key that is present.
 *
 * That second half is the whole point of this script. The rows it writes are
 * drafts of public statements about other people's businesses, and the moment
 * an operator opens the admin, corrects a summary, and publishes an entry, the
 * database - not this repo - holds the truth. An upsert would mean:
 *
 *   - a second run silently reverts an operator's correction to whatever
 *     lib/network-seed.ts said on the day it was written, and
 *   - worse, it writes `published = false` over a LIVE entry, taking a
 *     published card off the site with no error and no audit trail.
 *
 * Running a seed twice must never be able to unpublish anything. So the
 * default path writes only to keys that do not exist yet, and the destructive
 * columns are unreachable from this script entirely.
 *
 * `--force-copy` is the narrow, explicit opt-in for "the approved wording
 * changed and I want the existing drafts updated". It refreshes ONLY the copy
 * columns listed in NETWORK_SEED_COPY_FIELDS. It still never touches
 * `published`, `featured`, `displayOrder`, `secondaryCtaEnabled`, any price
 * column, or any media column. It can overwrite an operator's wording edit -
 * that is what it is for - which is why it is a flag and not the default.
 */

import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { networkEntries } from "../lib/db/schema/network";
import { checkDestinationUrl, NETWORK_KEYS } from "../lib/network";
import {
  NETWORK_SEED_COPY_FIELDS,
  NETWORK_SEED_ENTRIES,
  type NetworkSeedCopyField,
  type NetworkSeedEntry,
} from "../lib/network-seed";

type Outcome = "inserted" | "skipped" | "refreshed";

/**
 * Check the seed data before opening a connection.
 *
 * Reuses `checkDestinationUrl` from lib/network.ts rather than writing a
 * second URL check: it is a pure function with no React, no server-only
 * import, and no DB access, so a tsx script can call the exact same code the
 * admin write path calls. Two copies of an allowlist check is how one of them
 * ends up wrong.
 */
function validateSeed(entries: readonly NetworkSeedEntry[]): string[] {
  const problems: string[] = [];

  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.key)) {
      problems.push(`${entry.key}: duplicated in the seed data.`);
    }
    seen.add(entry.key);

    if (!(NETWORK_KEYS as readonly string[]).includes(entry.key)) {
      problems.push(`${entry.key}: not one of the locked NETWORK_KEYS.`);
    }

    const check = checkDestinationUrl(entry.key, entry.externalUrl);
    if (!check.ok) {
      problems.push(`${entry.key}: ${check.reason} (got ${entry.externalUrl})`);
    }

    // Belt and braces against a hand-edit. The DB refuses two rows that are
    // both published AND featured; nothing here is published, so the database
    // would NOT catch two featured drafts - but two featured drafts becomes
    // two hero cards the moment somebody publishes the second one.
    if (entry.published !== false) {
      problems.push(
        `${entry.key}: seeded rows must be drafts. A human publishes them in the admin.`,
      );
    }
  }

  const featured = entries.filter((e) => e.featured).map((e) => e.key);
  if (featured.length > 1) {
    problems.push(
      `More than one featured entry in the seed: ${featured.join(", ")}.`,
    );
  }

  return problems;
}

async function main() {
  const forceCopy = process.argv.includes("--force-copy");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const problems = validateSeed(NETWORK_SEED_ENTRIES);
  if (problems.length > 0) {
    console.error("Seed data is not publishable. Nothing was written.\n");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const db = drizzle(sql);

  const outcomes = new Map<string, Outcome>();

  try {
    const keys = NETWORK_SEED_ENTRIES.map((e) => e.key);
    const existingRows = await db
      .select({ key: networkEntries.key })
      .from(networkEntries)
      .where(inArray(networkEntries.key, keys));
    const existing = new Set(existingRows.map((r) => r.key));

    const missing = NETWORK_SEED_ENTRIES.filter((e) => !existing.has(e.key));

    if (missing.length > 0) {
      // `onConflictDoNothing` on the key covers the race between the SELECT
      // above and this INSERT (two operators, two shells). `returning` is what
      // the summary reports, so a row lost to that race prints as "skipped"
      // rather than as a lie.
      const inserted = await db
        .insert(networkEntries)
        .values(
          missing.map((entry) => ({
            key: entry.key,
            title: entry.title,
            eyebrow: entry.eyebrow,
            relationshipLabel: entry.relationshipLabel,
            summary: entry.summary,
            locationLabel: entry.locationLabel,
            externalUrl: entry.externalUrl,
            primaryCtaLabel: entry.primaryCtaLabel,
            secondaryCtaEnabled: entry.secondaryCtaEnabled,
            displayOrder: entry.displayOrder,
            featured: entry.featured,
            published: entry.published,
            // Media columns are omitted, not set to null: this script has no
            // opinion about them at all, and no destination has granted image
            // rights.
            //
            // A price is written ONLY when the seed carries a complete
            // confirmation record, and all five columns are set from that one
            // object so a partial write is not expressible here. The database
            // would reject a partial one anyway; the point of building it from
            // a single optional object is that the failure cannot reach the
            // database in the first place, in a script, against a live row.
            ...(entry.price
              ? {
                  priceLabel: entry.price.label,
                  priceQualification: entry.price.qualification,
                  priceSourceNote: entry.price.sourceNote,
                  priceConfirmedBy: entry.price.confirmedBy,
                  // Stamped at insert, paired with the actor above. The
                  // `_paired` CHECK rejects one without the other.
                  priceConfirmedAt: new Date(),
                  // End of day, so a valid-through date is good THROUGH that
                  // day rather than expiring at midnight as it begins.
                  priceValidThrough: new Date(
                    `${entry.price.validThrough}T23:59:59Z`,
                  ),
                }
              : {}),
          })),
        )
        .onConflictDoNothing({ target: networkEntries.key })
        .returning({ key: networkEntries.key });

      for (const row of inserted) outcomes.set(row.key, "inserted");
    }

    for (const entry of NETWORK_SEED_ENTRIES) {
      if (outcomes.get(entry.key) === "inserted") continue;

      if (!forceCopy) {
        outcomes.set(entry.key, "skipped");
        continue;
      }

      // Copy columns only. Built from NETWORK_SEED_COPY_FIELDS so adding a
      // column to the schema cannot quietly widen what a refresh overwrites -
      // a new column is refreshed only if somebody puts it on that list.
      const patch = Object.fromEntries(
        NETWORK_SEED_COPY_FIELDS.map((field) => [field, entry[field]]),
      ) as Pick<NetworkSeedEntry, NetworkSeedCopyField>;

      const updated = await db
        .update(networkEntries)
        .set(patch)
        .where(eq(networkEntries.key, entry.key))
        .returning({ key: networkEntries.key });

      outcomes.set(entry.key, updated.length > 0 ? "refreshed" : "skipped");
    }
  } finally {
    await sql.end();
  }

  const counts = { inserted: 0, skipped: 0, refreshed: 0 };
  console.log(
    forceCopy
      ? "Network seed (--force-copy: copy columns refreshed on existing rows)"
      : "Network seed (existing rows left untouched)",
  );
  for (const entry of NETWORK_SEED_ENTRIES) {
    const outcome = outcomes.get(entry.key) ?? "skipped";
    counts[outcome] += 1;
    const note =
      outcome === "skipped"
        ? "skipped   (already present, not modified)"
        : outcome === "inserted"
          ? "inserted  (draft, published = false)"
          : "refreshed (copy only)";
    console.log(`  ${entry.key.padEnd(24)} ${note}`);
  }
  console.log(
    `\n${counts.inserted} inserted, ${counts.skipped} skipped, ${counts.refreshed} refreshed.`,
  );
  console.log(
    "Every seeded row is a DRAFT. Publish each one deliberately in the admin.",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
