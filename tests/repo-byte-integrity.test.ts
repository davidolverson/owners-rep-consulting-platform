import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Guards RELINT-001 (REVIEW-NOTE).
 *
 * Two things in this repository are verified by hashing exact bytes:
 *
 *   - Migration SQL. tests/migration-integrity.test.ts reads the SHIPPED BYTES,
 *     and the agreement migration's survival through renumbering was proven by
 *     comparing its git blob hash. The hand-appended PL/pgSQL triggers exist
 *     ONLY in those bytes - drizzle cannot regenerate them.
 *
 * A carriage return in either place changes the digest without changing the
 * meaning, which is the worst shape of defect: the document reads identically
 * and the hash disagrees.
 *
 * WHY THIS READS THE WORKING TREE AND NOT `git show`
 * The index has been LF throughout; the defect was that WORKING COPIES were
 * CRLF, so anything hashing the checked-out file got a different answer. Reading
 * the working tree is therefore reading the surface that was actually wrong.
 *
 * DB-free and git-free on purpose, so CI runs it with no Postgres service and no
 * shelling out to git.
 *
 * ⛔ Do not "fix" a failure here by stripping \r in this test. The point is that
 * the bytes on disk are wrong; normalising them at read time would make this the
 * check-that-looks-at-nothing it was written to prevent.
 */

const REPO_ROOT = join(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** Files whose exact bytes participate in an integrity calculation. */
function integrityCriticalFiles(): string[] {
  const migrationsDir = join(REPO_ROOT, "drizzle", "migrations");
  const migrationSql = walk(migrationsDir).filter(
    (f) => f.endsWith(".sql") || f.endsWith(".json"),
  );
  return migrationSql;
}

describe("repository byte integrity", () => {
  // Anchor: prove the subject exists before asserting anything about it, so a
  // moved directory fails loudly instead of passing vacuously over zero files.
  it("finds the integrity-critical files it is supposed to be guarding", () => {
    const files = integrityCriticalFiles();
    expect(files.length).toBeGreaterThan(20);
    expect(files.some((f) => f.endsWith("0012_lumpy_bucky.sql"))).toBe(true);
    expect(files.some((f) => f.endsWith("_journal.json"))).toBe(true);
  });

  it("has no carriage return in any integrity-critical file", () => {
    const offenders: string[] = [];

    for (const file of integrityCriticalFiles()) {
      const bytes = readFileSync(file);
      if (bytes.includes(0x0d)) {
        offenders.push(file.slice(REPO_ROOT.length + 1).replace(/\\/g, "/"));
      }
    }

    // Name every offender. A count alone sends the next reader hunting.
    expect(offenders).toEqual([]);
  });

  it("declares a .gitattributes policy that keeps it that way", () => {
    const attrs = readFileSync(join(REPO_ROOT, ".gitattributes"), "utf8");

    // The policy must be eol=lf, not merely `-text`. `-text` keeps a blob stable
    // on checkout but still permits a CRLF working copy to be committed AS CRLF,
    // so the canonical bytes can drift silently at commit time instead.
    for (const pattern of ["*.sql", "*.md"]) {
      const line = attrs
        .split("\n")
        .find((l) => l.trim().startsWith(pattern) && !l.trim().startsWith("#"));
      expect(line, `no .gitattributes rule for ${pattern}`).toBeDefined();
      expect(line, `${pattern} must be text eol=lf`).toContain("text eol=lf");
    }
  });
});
