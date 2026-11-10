import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * THE NETWORK MIGRATION, READ AS THE BYTES THAT SHIP.
 *
 * Same doctrine as tests/migration-integrity.test.ts, and the same failure
 * mode: everything below the drizzle-generated part of a migration is
 * invisible to drizzle, so REGENERATING this file - the obvious response to a
 * numbering collision after a merge - produces SQL that creates the same table
 * and drops the rules. Typecheck, lint, the suite and the build all stay green
 * while that happens, because nothing else in the repository reads a CHECK
 * constraint or a partial index.
 *
 * There is a second, worse regeneration hazard here that has no counterpart in
 * the earlier migrations, and it is the reason for the cast assertions below.
 * See `the lead_kind casts` block.
 *
 * These assertions read bytes, not behaviour. Behaviour needs a real Postgres
 * and CI has no Docker. Bytes are what a regeneration actually destroys.
 */

const MIGRATIONS_DIR = join(process.cwd(), "drizzle", "migrations");
const TAG = "0018_hard_blade";
const FILE = join(MIGRATIONS_DIR, `${TAG}.sql`);

function journalTags(): string[] {
  const journal = JSON.parse(
    readFileSync(join(MIGRATIONS_DIR, "meta", "_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  return journal.entries.map((e) => e.tag);
}

describe("the network migration exists at all", () => {
  /**
   * THE ANCHOR, AND IT IS NOT DECORATION. Every assertion in this file is a
   * `toContain` against the file's text. A renamed, renumbered or deleted
   * migration would make `sql` empty and every one of them would pass while
   * the entire network schema was gone. So the file, its size and its place in
   * the journal are proved first.
   */
  it("is on disk", () => {
    expect(existsSync(FILE), `${TAG}.sql is missing`).toBe(true);
  });

  it("is not empty", () => {
    expect(readFileSync(FILE, "utf8").trim().length).toBeGreaterThan(200);
  });

  it("is the migration the journal actually applies", () => {
    // A .sql the journal does not name is never run; a journal entry with no
    // file breaks the migrator. Either way the bytes below would be fiction.
    expect(journalTags(), `${TAG} is not in the migration journal`).toContain(TAG);
  });
});

const sql = () => readFileSync(FILE, "utf8");

describe("the network_entries table and its indexes", () => {
  it("creates the table", () => {
    expect(sql()).toContain('CREATE TABLE "network_entries"');
  });

  it("keeps the unique key index, so a destination cannot be defined twice", () => {
    // Two rows for `partner-resort` is two different prices, two different
    // links and no way to say which one the homepage renders.
    expect(sql()).toMatch(
      /CREATE UNIQUE INDEX "network_entries_key_idx" ON "network_entries"[^;]*\("key"\)/,
    );
  });

  it("keeps the ONE-published-featured rule as a unique index, restricted to published AND featured", () => {
    /**
     * Two things have to survive together and each is useless alone.
     *
     * UNIQUE on a constant expression is what makes it "at most one row". Lose
     * the UNIQUE and it becomes an ordinary index that permits any number of
     * featured cards, and the homepage renders whichever the planner returned
     * first - a layout that changes between deploys with no code change.
     *
     * The WHERE is what makes it survivable. Without the `published and
     * featured` restriction, the rule would apply to DRAFTS too: an editor
     * could not prepare a replacement feature card without first un-featuring
     * the live one, so the homepage would have no feature in the gap.
     */
    const src = sql();
    expect(src).toContain(
      'CREATE UNIQUE INDEX "network_entries_one_featured_idx"',
    );
    expect(
      src,
      "the one-featured index lost its published-and-featured restriction",
    ).toMatch(
      /"network_entries_one_featured_idx"[^;]*WHERE\s+"network_entries"\."published"\s+and\s+"network_entries"\."featured"/i,
    );
  });

  it("keeps all three network_entries CHECK constraints", () => {
    /**
     * These three are the database half of rules the zod schema also states.
     * Both halves are needed: zod says WHICH FIELD is wrong in the editor, and
     * the constraint is what holds when an admin has two tabs open, when a
     * script writes a row, or when a future action forgets one of them.
     *
     *   price_qualified            an unqualified figure is a price claim
     *   price_confirmation_paired  a timestamp with no person names nobody
     *   image_alt_present          a photo with no alt text is invisible to a
     *                              screen reader and unfixable after the fact
     */
    const src = sql();
    for (const name of [
      "network_entries_price_qualified",
      "network_entries_price_confirmation_paired",
      "network_entries_image_alt_present",
    ]) {
      expect(src, `0018 lost ${name}`).toContain(`CONSTRAINT "${name}"`);
    }
  });

  it("the confirmation pair is checked BOTH ways, not just one", () => {
    // `(a is null) = (b is null)` rejects either half arriving alone. A
    // one-sided `a is not null or b is null` would let a name with no
    // timestamp through, which is not a confirmation record.
    expect(sql()).toMatch(
      /\("network_entries"\."price_confirmed_at" is null\)\s*=\s*\("network_entries"\."price_confirmed_by" is null\)/,
    );
  });
});

describe("the leads columns the network arm writes", () => {
  it("adds both network columns to leads", () => {
    const src = sql();
    expect(src).toContain('ALTER TABLE "leads" ADD COLUMN "network_interest_key"');
    expect(src).toContain('ALTER TABLE "leads" ADD COLUMN "network_request_type"');
  });

  it("teaches lead_kind the value the whole feature is built on", () => {
    // Without this the first network submission throws 22P02 on insert. The
    // code-level enum agreeing with itself proves nothing about the database.
    expect(sql()).toMatch(
      /ALTER TYPE "public"\."lead_kind" ADD VALUE 'network'/,
    );
  });

  it("keeps both leads_network_* CHECK constraints", () => {
    /**
     * Two-way constraints, and the pairing is the point: a network lead MUST
     * carry a destination and a request type, and a remodel or consulting lead
     * must NOT. A one-way rule would allow a consulting row that names a
     * destination, which is an enquiry filed against a business relationship
     * nobody raised.
     */
    const src = sql();
    for (const name of [
      "leads_network_key_matches_kind",
      "leads_network_request_type_matches_kind",
    ]) {
      expect(src, `0018 lost ${name}`).toContain(`CONSTRAINT "${name}"`);
    }
  });
});

describe("the lead_kind casts, which are a deployment requirement and not a style choice", () => {
  /**
   * ⛔ THE COLUMN IS CAST TO TEXT. THE LITERAL IS NOT CAST TO THE ENUM.
   *
   *     "leads"."lead_kind"::text = 'network'      <- what ships
   *     "leads"."lead_kind" = 'network'::lead_kind <- what breaks deployment
   *
   * WHY, MEASURED RATHER THAN ASSUMED. Postgres raises 55P04 "unsafe use of
   * new value of enum type" when `ALTER TYPE ... ADD VALUE` and a USE of that
   * new value occur in the same transaction. Line 2 of this migration adds
   * 'network' to lead_kind, and the two CHECK constraints at the bottom of the
   * same file use it.
   *
   * Drizzle's migrator applies every pending file inside ONE transaction, so
   * "put it in the next migration" does not help either: a fresh environment
   * runs 0018 and 0019 together and hits the same error. Casting the COLUMN to
   * text sidesteps it, because the comparison is then text-to-text and the new
   * enum label is never evaluated as an enum value inside the adding
   * transaction.
   *
   * This is exactly the kind of hand-correction drizzle cannot regenerate. A
   * future `drizzle-kit generate` that rewrites these constraints will emit the
   * enum-cast form, every gate will stay green, and the failure will appear
   * only on a deploy against a database that does not yet know 'network' -
   * which is every environment except the one it was developed on.
   */
  const CONSTRAINT_LINES = () =>
    sql()
      .split(/-->\s*statement-breakpoint/)
      .filter((s) => /leads_network_\w+_matches_kind/.test(s));

  it("found the constraint statements to inspect", () => {
    // Anchor. Both assertions below are negative-shaped over these statements.
    expect(CONSTRAINT_LINES().length).toBe(2);
  });

  it("casts the COLUMN to text in every network constraint", () => {
    const uncast = CONSTRAINT_LINES().filter(
      (s) => !/"lead_kind"::text/.test(s),
    );
    expect(
      uncast,
      "a leads_network_* constraint no longer casts lead_kind to text; see 55P04 above",
    ).toEqual([]);
  });

  it("never casts the literal to the enum type", () => {
    const enumCast = CONSTRAINT_LINES().filter((s) =>
      /'network'\s*::/.test(s),
    );
    expect(
      enumCast,
      "a leads_network_* constraint casts 'network' to the enum, which raises 55P04 on deploy",
    ).toEqual([]);
  });

  it("the cast detector can actually tell the two forms apart", () => {
    /**
     * VERIFY THE VERIFIER. Both assertions above are absence checks over a
     * filtered list, and a broken filter would empty the list and pass. These
     * two synthetic statements are the safe form and the breaking form; the
     * detector has to accept one and reject the other.
     */
    const safe =
      `ALTER TABLE "leads" ADD CONSTRAINT "leads_network_key_matches_kind" CHECK (case when "leads"."lead_kind"::text = 'network' then "leads"."network_interest_key" is not null else "leads"."network_interest_key" is null end);`;
    const breaking =
      `ALTER TABLE "leads" ADD CONSTRAINT "leads_network_key_matches_kind" CHECK (case when "leads"."lead_kind" = 'network'::"public"."lead_kind" then "leads"."network_interest_key" is not null else "leads"."network_interest_key" is null end);`;

    expect(/"lead_kind"::text/.test(safe), "the safe form is not recognised").toBe(true);
    expect(/'network'\s*::/.test(safe), "the safe form was flagged as an enum cast").toBe(false);

    expect(/"lead_kind"::text/.test(breaking), "the breaking form was read as safe").toBe(false);
    expect(/'network'\s*::/.test(breaking), "the breaking form is not detected").toBe(true);
  });
});
