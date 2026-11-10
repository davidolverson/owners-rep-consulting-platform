import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * CI-runnable guard for JUR-001 (REVIEW-NOTE).
 *
 * `scripts/verify-jurisdiction-constraints.sh` is the real proof - it applies
 * all 16 migrations to a live Postgres and attacks the constraint 16 ways. It
 * needs Docker, and CI has none, so the behavioural proof cannot run there.
 *
 * This is the part that CAN run in CI: the shipped SQL and the schema fragment
 * that generates it both express the rule as "contains a non-whitespace
 * character", and neither has drifted back to the `btrim` form.
 *
 * WHY THE btrim FORM IS BANNED RATHER THAN JUST "THE NEW FORM IS PRESENT"
 * A one-sided check passes if someone ADDS a second constraint with the old
 * predicate, or reverts the schema while leaving 0015 in place. The rule that
 * matters is that no *live* expression of this constraint uses one-argument
 * btrim, because one-argument btrim strips spaces only - measured on Postgres
 * 16, `btrim(E'\t\n  \t')` has length 5.
 */

const MIGRATIONS_DIR = join(process.cwd(), "drizzle", "migrations");
const SCHEMA = join(process.cwd(), "lib", "db", "schema", "jurisdiction.ts");
const CONSTRAINT = "jurisdiction_reviews_bounded_scope_needs_limitation";
/** One-argument btrim applied to the limitation column. The banned shape. */
const BTRIM_FORM = /length\s*\(\s*btrim\s*\(\s*"?jurisdiction_reviews"?\.?"?bounded_scope_limitation"?\s*\)\s*\)/i;
const REGEX_FORM = /~\s*'\[\^\[:space:\]\]'/;

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => join(MIGRATIONS_DIR, f));
}

/** Every statement that ADDs this constraint, newest migration last. */
function addStatements(): { file: string; sql: string }[] {
  const out: { file: string; sql: string }[] = [];
  for (const file of migrationFiles()) {
    const sql = readFileSync(file, "utf8");
    if (!sql.includes(CONSTRAINT)) continue;
    for (const stmt of sql.split("--> statement-breakpoint")) {
      if (stmt.includes(CONSTRAINT) && /ADD\s+CONSTRAINT/i.test(stmt)) {
        out.push({ file: file.replace(/\\/g, "/").split("/").pop()!, sql: stmt });
      }
    }
  }
  return out;
}

describe("JUR-001 the bounded-scope constraint tests for non-whitespace, not btrim length", () => {
  it("the constraint exists in the shipped migrations at all", () => {
    // The anchor. Every assertion below is vacuous if nothing defines it.
    const adds = addStatements();
    expect(adds.length, "no migration ADDs the constraint").toBeGreaterThan(0);
  });

  it("the LAST migration to define it uses the non-whitespace predicate", () => {
    const adds = addStatements();
    const last = adds[adds.length - 1]!;
    expect(last.sql, `${last.file} should use the regex form`).toMatch(REGEX_FORM);
    expect(last.sql, `${last.file} still uses one-argument btrim`).not.toMatch(BTRIM_FORM);
  });

  it("0015 drops the old constraint before adding the new one", () => {
    // Without the DROP, the ADD fails on an existing database and the whole
    // migration aborts - the fix would only ever work from zero.
    const sql = readFileSync(join(MIGRATIONS_DIR, "0015_perpetual_sway.sql"), "utf8");
    const dropAt = sql.search(new RegExp(`DROP\\s+CONSTRAINT\\s+"?${CONSTRAINT}"?`, "i"));
    const addAt = sql.search(new RegExp(`ADD\\s+CONSTRAINT\\s+"?${CONSTRAINT}"?`, "i"));
    expect(dropAt, "0015 does not DROP the old constraint").toBeGreaterThan(-1);
    expect(addAt).toBeGreaterThan(-1);
    expect(dropAt).toBeLessThan(addAt);
  });

  it("the drizzle schema fragment matches the shipped SQL", () => {
    // If these drift, the next `drizzle-kit generate` silently re-adds the old
    // predicate as a brand-new migration.
    //
    // Comments are stripped FIRST. The first draft of this assertion matched
    // the word "btrim" inside the comment that explains why btrim was wrong,
    // and failed - the same mention-vs-expression mistake this file is about.
    // Only executable code can express the constraint, so only executable code
    // is examined.
    const raw = readFileSync(SCHEMA, "utf8");
    const code = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");

    expect(code).toContain(CONSTRAINT);
    expect(code).toMatch(REGEX_FORM);
    expect(code, "schema reverted to the btrim form").not.toMatch(/btrim\(/);

    // Verify-the-verifier: the stripper must actually have removed something,
    // or this is asserting against the full file and the ban is meaningless.
    expect(raw.length, "comment stripper removed nothing").toBeGreaterThan(code.length);
    expect(raw, "the explanatory comment should still exist in the file").toMatch(/btrim/);
  });

  it("no migration anywhere leaves a live btrim-form definition of this constraint", () => {
    // 0013 legitimately still contains the old form as history - it is the
    // migration that created it. What must not exist is a btrim ADD that is
    // NEWER than the regex ADD.
    const adds = addStatements();
    const lastRegex = adds.map((a) => REGEX_FORM.test(a.sql)).lastIndexOf(true);
    const lastBtrim = adds.map((a) => BTRIM_FORM.test(a.sql)).lastIndexOf(true);
    expect(lastRegex, "no ADD uses the regex form").toBeGreaterThan(-1);
    expect(
      lastBtrim,
      `a btrim-form ADD in ${adds[lastBtrim]?.file} is newer than the regex form`,
    ).toBeLessThan(lastRegex);
  });
});
