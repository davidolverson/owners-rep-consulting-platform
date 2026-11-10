import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Two defects this file exists to catch, both found on 2026-08-11 while
 * reconciling the consent and agreement branches.
 *
 * ONE: both branches independently generated migration index 0011. Drizzle
 * numbers from whatever snapshot the branch was cut against, so two features
 * developed in parallel each believe they are next in line. Merged, the journal
 * carries two entries claiming the same idx and migration order stops being
 * deterministic. Nothing in the suite noticed, because nothing read the journal.
 *
 * TWO - the expensive one: the agreements migration is hand-augmented. Drizzle
 * generates the table, the indexes and the CHECK constraints, but it cannot
 * generate a trigger, so the rules that actually enforce immutability were
 * written by hand and appended. Regenerating that migration - the obvious way
 * to resolve the numbering collision - produces a file that creates the same
 * table and drops every trigger. Typecheck, lint, all 637 tests and the
 * production build stay green, because none of them look at a trigger. The
 * guarantee would have been deleted in silence.
 *
 * So these assertions read the migration bytes that ship. They are deliberately
 * anchored: each one first proves the thing it inspects exists, so a renamed
 * file or a moved table fails loudly here instead of passing vacuously. A guard
 * satisfied by absence is the defect it was written to prevent.
 *
 * scripts/verify-agreement-constraints.sh proves these rules BEHAVE, against a
 * disposable Postgres. It needs Docker, so CI cannot run it. This file cannot
 * prove behaviour, only that the definitions were not lost - which is the
 * failure mode a regeneration actually produces.
 */

const MIGRATIONS_DIR = join(process.cwd(), "drizzle", "migrations");

type JournalEntry = { idx: number; tag: string; when: number };

function journal(): { entries: JournalEntry[] } {
  return JSON.parse(
    readFileSync(join(MIGRATIONS_DIR, "meta", "_journal.json"), "utf8"),
  );
}

function sqlFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));
}

function sqlFor(tag: string): string {
  return readFileSync(join(MIGRATIONS_DIR, `${tag}.sql`), "utf8");
}

describe("the migration journal", () => {
  it("has entries to check at all", () => {
    // The anchor. Every assertion below iterates the journal, and an empty
    // journal would satisfy all of them without reading a single migration.
    expect(journal().entries.length).toBeGreaterThan(0);
  });

  it("gives every migration a distinct index", () => {
    const indices = journal().entries.map((e) => e.idx);
    const duplicated = indices.filter((i, n) => indices.indexOf(i) !== n);

    // Names the colliding index rather than reporting a bare count, because the
    // fix is to renumber a specific migration.
    expect(duplicated).toEqual([]);
  });

  it("gives every migration a distinct tag", () => {
    const tags = journal().entries.map((e) => e.tag);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it("numbers migrations consecutively from zero", () => {
    // A gap means a migration was deleted without renumbering its successors,
    // which leaves the snapshot chain pointing at a file that is not there.
    const indices = journal().entries.map((e) => e.idx).sort((a, b) => a - b);
    expect(indices).toEqual(indices.map((_, n) => n));
  });

  it("points every entry at a file that exists", () => {
    const missing = journal()
      .entries.map((e) => `${e.tag}.sql`)
      .filter((f) => !sqlFiles().includes(f));

    expect(missing).toEqual([]);
  });

  it("leaves no migration file unreferenced by the journal", () => {
    // The other direction. A regeneration that writes a new .sql while the
    // journal still names the old one applies neither reliably.
    const tagged = journal().entries.map((e) => `${e.tag}.sql`);
    const orphans = sqlFiles().filter((f) => !tagged.includes(f));

    expect(orphans).toEqual([]);
  });

  it("chains each snapshot to the one before it", () => {
    const entries = [...journal().entries].sort((a, b) => a.idx - b.idx);
    const snapshot = (idx: number) =>
      JSON.parse(
        readFileSync(
          join(MIGRATIONS_DIR, "meta", `${String(idx).padStart(4, "0")}_snapshot.json`),
          "utf8",
        ),
      );

    const breaks = entries
      .slice(1)
      .filter((e) => snapshot(e.idx).prevId !== snapshot(e.idx - 1).id)
      .map((e) => e.tag);

    // A broken chain is how a hand-resolved merge conflict shows up: the file
    // is present and the SQL is fine, but drizzle's view of schema history
    // forked, so the next generate diffs against the wrong baseline.
    expect(breaks).toEqual([]);
  });
});

describe("enum values the database permits, against the ones the code uses", () => {
  /**
   * A list enumerated in two places drifts, and the drift is invisible until a
   * real row hits it. The exact shape of this has bitten a sibling project:
   * source-level tests all passed while the feature was completely broken in
   * production, because the database's enumeration had never learned the new
   * value, and no test inserted a row.
   *
   * `draft` is the one that matters here. The jurisdiction gate is built on it
   * - an engagement must exist to be screened, and must not be billable in the
   * window between forming and screening - so a database that does not know
   * `draft` turns the whole gate into a runtime error at the first create.
   *
   * Compared BOTH directions on purpose. A missing value breaks writes; an
   * extra one the code never emits is a value nothing can produce and usually
   * means a rename landed on one side only.
   */
  const enumValuesFromMigrations = (typeName: string): string[] => {
    for (const entry of journal().entries) {
      const m = sqlFor(entry.tag).match(
        new RegExp(`CREATE TYPE "public"\\."${typeName}" AS ENUM\\(([^)]*)\\)`),
      );
      if (!m) continue;
      const values = [...m[1].matchAll(/'([^']+)'/g)].map((v) => v[1]);
      // Later migrations may ADD VALUE; fold those in, in declared position.
      for (const e of journal().entries) {
        for (const add of sqlFor(e.tag).matchAll(
          new RegExp(`ALTER TYPE "public"\\."${typeName}" ADD VALUE '([^']+)'`, "g"),
        )) {
          if (!values.includes(add[1])) values.push(add[1]);
        }
      }
      return values;
    }
    return [];
  };

  it("finds the engagement_status type at all", () => {
    // Anchor: an empty list would satisfy a subset check silently.
    expect(enumValuesFromMigrations("engagement_status").length).toBeGreaterThan(0);
  });

  it("permits every status the validator can emit", async () => {
    const { engagementStatuses } = await import("@/lib/validators/engagement");
    const permitted = enumValuesFromMigrations("engagement_status");
    const unwritable = engagementStatuses.filter((s) => !permitted.includes(s));

    // These are the ones that would throw 22P02 on a real insert.
    expect(unwritable, "the code can emit a status the database rejects").toEqual([]);
  });

  it("emits every status the database permits", async () => {
    const { engagementStatuses } = await import("@/lib/validators/engagement");
    const permitted = enumValuesFromMigrations("engagement_status");
    const unreachable = permitted.filter(
      (s) => !(engagementStatuses as readonly string[]).includes(s),
    );

    expect(unreachable, "the database permits a status nothing can produce").toEqual([]);
  });

  it("knows draft specifically, because the jurisdiction gate is built on it", () => {
    expect(enumValuesFromMigrations("engagement_status")).toContain("draft");
  });
});

describe("the consent migration", () => {
  // Same hazard as the agreements triggers, and it caught me out: this
  // constraint is hand-appended SQL, not declared in lib/db/schema/consent.ts,
  // so grepping the schema for `check(` finds nothing and a regeneration drops
  // it without a word. scripts/verify-consent-constraints.sh proves it behaves,
  // but that needs Docker and CI cannot run it.
  const creating = journal()
    .entries.filter((e) => /CREATE TABLE "phone_suppressions"/.test(sqlFor(e.tag)))
    .map((e) => e.tag);

  it("is exactly one migration", () => {
    expect(creating).toHaveLength(1);
  });

  it("keeps the constraint that re-consent cannot predate the revocation", () => {
    // Without it, a backfill can write consent older than the revocation it
    // supersedes and the audit trail says the person un-revoked before they
    // revoked.
    const sql = sqlFor(creating[0]);
    expect(sql).toContain(
      'CONSTRAINT "phone_suppressions_reconsent_after_revocation"',
    );
    expect(sql).toMatch(
      /"superseded_by_consent_at" IS NULL OR "superseded_by_consent_at" >= "revoked_at"/,
    );
  });

  it("keeps the consent-needs-disclosure constraints on every table that collects it", () => {
    // Three tables collect consent. A constraint on leads alone would leave the
    // other two able to store consent nobody can produce the wording for.
    const sql = sqlFor(creating[0]);
    for (const table of ["leads", "clients", "bookings"]) {
      expect(sql, `${table} lost its consent-needs-disclosure constraint`).toContain(
        `"${table}_consent_needs_disclosure"`,
      );
    }
  });
});

describe("the consent-events migration", () => {
  // CONSENT-001. Everything below `-- HAND-APPENDED` in 0016 is invisible to
  // drizzle: the two triggers that make the table append-only, and four CHECK
  // constraints. Regenerating that migration deletes all of it, and typecheck,
  // lint, the full suite and the build stay green while it does, because
  // nothing else in the suite reads a trigger. That is exactly how the
  // agreement triggers were nearly lost.
  //
  // scripts/verify-consent-history.sh proves the BEHAVIOUR against a real
  // database; this reads the shipped bytes, because CI has no Docker.
  const creating = journal()
    .entries.filter((e) => /CREATE TABLE "consent_events"/.test(sqlFor(e.tag)))
    .map((e) => e.tag);

  it("is exactly one migration", () => {
    // The anchor. If the table is created nowhere, every assertion below passes
    // vacuously.
    expect(creating).toHaveLength(1);
  });

  it("keeps BOTH append-only triggers and the function they call", () => {
    const sql = sqlFor(creating[0]);
    expect(sql).toContain("FUNCTION consent_events_no_mutation()");
    expect(sql).toMatch(/CREATE TRIGGER consent_events_no_update\s+BEFORE UPDATE ON "consent_events"/);
    expect(sql).toMatch(/CREATE TRIGGER consent_events_no_delete\s+BEFORE DELETE ON "consent_events"/);
  });

  it("keeps the constraints that stop a row claiming to be evidence", () => {
    const sql = sqlFor(creating[0]);
    for (const name of [
      "consent_events_subject_type_known",
      "consent_events_action_known",
      "consent_events_given_is_complete",
      "consent_events_withdrawn_has_no_consent",
    ]) {
      expect(sql, `0016 lost ${name}`).toContain(`CONSTRAINT "${name}"`);
    }
  });

  it("a withdrawal can never carry a consent timestamp", () => {
    // The one that matters most: without it a revocation row reads as a
    // consent, which is worse than having no record at all.
    expect(sqlFor(creating[0])).toMatch(
      /"action" <> 'withdrawn' OR "consent_at" IS NULL/,
    );
  });
});

describe("the agreements migration", () => {
  // Resolved once, by content rather than by filename, so renumbering the
  // migration does not quietly disable everything below it.
  const creating = journal()
    .entries.filter((e) => /CREATE TABLE "agreements"/.test(sqlFor(e.tag)))
    .map((e) => e.tag);

  it("is exactly one migration", () => {
    // The anchor for this block. If the table is created nowhere, or in two
    // places after a bad merge, every trigger assertion below is meaningless.
    expect(creating).toHaveLength(1);
  });

  const sql = () => sqlFor(creating[0]);

  it("keeps the trigger that rejects mutation after execution", () => {
    // Not a CHECK: a CHECK sees only the new row. Whether an executed
    // agreement's text CHANGED is a question only a trigger can ask, and it is
    // the whole of what "an executed agreement does not change" means.
    expect(sql()).toContain(
      "CREATE OR REPLACE FUNCTION agreements_reject_mutation_after_execution()",
    );
    expect(sql()).toContain("CREATE TRIGGER agreements_no_mutation_after_execution");
    expect(sql()).toMatch(/BEFORE UPDATE ON "agreements"/);
  });

  it("keeps the trigger that rejects deletion after execution", () => {
    // Deleting an executed agreement is editing it with fewer traces. Void
    // leaves the row and its reason; DELETE leaves nothing to produce later.
    expect(sql()).toContain(
      "CREATE OR REPLACE FUNCTION agreements_reject_delete_after_execution()",
    );
    expect(sql()).toContain("CREATE TRIGGER agreements_no_delete_after_execution");
    expect(sql()).toMatch(/BEFORE DELETE ON "agreements"/);
  });

  it("watches the executed text itself for mutation", () => {
    // The trigger is only as good as the column list it compares. Losing this
    // one line would leave the trigger installed, firing, and blind to the
    // edit that matters most.
    expect(sql()).toMatch(
      /NEW\.executed_body_snapshot IS DISTINCT FROM OLD\.executed_body_snapshot/,
    );
    expect(sql()).toMatch(
      /NEW\.executed_body_sha256 IS DISTINCT FROM OLD\.executed_body_sha256/,
    );
  });

  it("keeps the self-referencing supersession foreign key", () => {
    // Drizzle omits this one: the column points back into the table being
    // created, so it is added after the fact and a regeneration drops it.
    // Without it, superseded_by_agreement_id can name an agreement that was
    // never written.
    expect(sql()).toContain('CONSTRAINT "agreements_superseded_by_fk"');
    expect(sql()).toMatch(/REFERENCES "agreements"\("id"\) ON DELETE RESTRICT/);
  });

  it("raises a named error rather than failing silently", () => {
    // A trigger that returns without raising accepts the write. The ERRCODE is
    // what verify-agreement-constraints.sh matches on to prove a rejection came
    // from this rule and not from a syntax error on the way to it.
    const raises = sql().match(/RAISE EXCEPTION/g) ?? [];
    expect(raises).toHaveLength(2);
    expect(sql()).toContain("ERRCODE = 'integrity_constraint_violation'");
  });
});
