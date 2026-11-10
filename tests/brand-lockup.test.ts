import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The wordmark is the same wordmark everywhere it renders.
 *
 * WHY THIS EXISTS
 * The lockup is DUPLICATED MARKUP, not a shared component: the header and the
 * footer each hand-roll it, and components/brand/logo.tsx exports a third copy
 * as `LogoLockup` with no call sites. On 2026-08-13 the header was corrected to
 * the comp's treatment - one gold, one weight, both lines letterspaced to equal
 * width - and the other two kept shipping bold white over muted grey.
 *
 * That is this project's most repeated failure: the named instance gets fixed
 * and its siblings ship. It has now happened with a licence claim, with a
 * metaDescription carrying an owner figure, with the rate, and here.
 *
 * ⛔ The right fix is for all three to render ONE component. Until that
 * refactor happens, this holds them to the same values so they cannot drift
 * apart silently - and it will keep passing once they are unified, because it
 * asserts the treatment rather than the number of copies.
 */

const ROOTS = ["app", "components"];

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (/\.tsx$/.test(full)) acc.push(full);
  }
  return acc;
}

/** Comments quote the retired treatment on purpose; strip before asserting. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const files = ROOTS.flatMap((r) => walk(join(process.cwd(), r)));

/**
 * ⛔ THE INVOICE DOCUMENT IS EXEMPT, AND THE REASON MATTERS.
 *
 * This guard found it on its first run, which is the point - but it is not a
 * defect there. `components/invoicing/invoice-document.tsx` is a PRINTABLE
 * document rendered on white, and the brand gold is #D4AF37: roughly 2:1 on
 * white, which fails AA badly and prints as a pale smear. `text-muted-foreground`
 * is the correct choice on that surface, so forcing the marketing treatment on
 * it would trade a cosmetic inconsistency for an unreadable client document.
 *
 * The exemption is by PATH rather than by filename so a second print surface
 * inherits it, and it is narrow: everything under components/invoicing renders
 * to paper or to a PDF, nothing else does.
 */
const PRINT_SURFACES = /^components\/invoicing\//;

/** A file renders the wordmark if it contains the second line as text. */
const lockups = files
  .filter((f) => /\b(CONSTRUCTION|Construction)\s*(<\/span>|<\/p>|\n)/.test(code(f)))
  .filter((f) => !PRINT_SURFACES.test(f.slice(process.cwd().length + 1).replace(/\\/g, "/")));

function rel(f: string) {
  return f.slice(process.cwd().length + 1).replace(/\\/g, "/");
}

describe("every wordmark renders the same lockup", () => {
  it("found the lockups to check", () => {
    // Guards the guard: a renamed component would make everything below pass
    // by checking nothing, which is the exact failure this file is about.
    expect(lockups.length, "no wordmark found - the matcher is broken").toBeGreaterThanOrEqual(2);
  });

  it("no lockup sets its second line in a muted colour", () => {
    // The specific regression. "CONSTRUCTION" was grey while "SOLUTIONS" was
    // white, which reads as two things stacked rather than one mark.
    const offenders = lockups
      .filter((f) => /(text-chrome-muted|text-muted-foreground)/.test(code(f)))
      .map(rel);
    expect(
      offenders,
      "the wordmark is one gold at one weight; a muted second line is the retired treatment",
    ).toEqual([]);
  });

  it("no lockup mixes weights across its two lines", () => {
    // font-semibold over font-medium was the old pairing.
    const offenders = lockups
      .filter((f) => {
        const src = code(f);
        return /font-semibold/.test(src) && /font-medium/.test(src);
      })
      .map(rel);
    expect(offenders, "both lines carry the same weight").toEqual([]);
  });

  it("every lockup letterspaces its two lines to equal width", () => {
    // "SOLUTIONS" is four characters shorter, so it carries the wider
    // tracking. Equal tracking is what made it sit visibly narrow.
    for (const f of lockups) {
      const src = code(f);
      expect(src, `${rel(f)} does not widen the shorter line`).toMatch(
        /tracking-\[0\.42em\]/,
      );
      expect(
        src,
        `${rel(f)} still uses the retired 0.28em on its second line`,
      ).not.toMatch(/tracking-\[0\.28em\]/);
    }
  });
});
