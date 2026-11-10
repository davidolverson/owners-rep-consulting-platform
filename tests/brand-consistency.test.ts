import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Every marketing sheet wears the same brand as the homepage.
 *
 * The Obsidian Capital redesign converted the homepage to a single gold accent
 * and left the interior pages on the pre-redesign two-accent system. Measured
 * 2026-08-12: the homepage used `text-brand-red` fourteen times and
 * `text-brand-blue` ZERO times, while /privacy and /about were bronze-DOMINANT
 * - /privacy rendered its own H1 accent in bronze. Seven pages diverged, and
 * the funnel read as two different brands depending which page you landed on.
 *
 * ⛔ `--brand-red` is GOLD (#8A6414 paper / #D4AF37 inverted) and
 * `--brand-blue` is BRONZE. The token names are stale from before the rebrand,
 * which is exactly why this drifted without anyone seeing it.
 *
 * Bronze is not deleted - it remains a defined token, and the guard is about
 * the marketing funnel agreeing with itself, not about banning a colour.
 */

const MARKETING = join(process.cwd(), "app", "(marketing)");

function pages(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) pages(full, acc);
    else if (entry === "page.tsx") acc.push(full);
  }
  return acc;
}

const files = pages(MARKETING).map((path) => ({
  rel: path.slice(MARKETING.length + 1).replace(/\\/g, "/"),
  source: readFileSync(path, "utf8"),
}));

describe("the marketing funnel wears one brand", () => {
  it("found the marketing sheets", () => {
    // Guards the guard: a moved route group would empty this list and make
    // every assertion below pass against nothing.
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it("uses the gold accent, never the bronze one, on any marketing sheet", () => {
    const offenders = files
      .filter((f) => /\btext-brand-blue\b/.test(f.source))
      .map((f) => f.rel);
    expect(
      offenders,
      "bronze accent on a sheet whose homepage counterpart is gold",
    ).toEqual([]);
  });

  it("gives every interior hero the same typography as the homepage", () => {
    // Five different line-heights shipped across these heroes (0.85, 0.88,
    // 0.9, 1.0 and none), so a heading sat differently on every page.
    const wrong: string[] = [];
    for (const f of files) {
      const m = /<h1 className="(font-display[^"]*)"/.exec(f.source);
      if (!m) continue;
      const cls = m[1]!;
      if (!/leading-\[1\.05\]/.test(cls)) wrong.push(`${f.rel}: no leading-[1.05]`);
      if (!/tracking-\[-0\.01em\]/.test(cls)) wrong.push(`${f.rel}: no tracking`);
    }
    expect(wrong, "hero typography drifted from the homepage").toEqual([]);
  });

  it("keeps the eyebrow gold on every sheet", () => {
    // Sheets that render through <SheetHero> put the eyebrow inside that
    // component (asserted below). Their first mono-label-xs in-file is often
    // a dark-panel caption (`text-white/70`), not the page eyebrow — so the
    // old "first mono-label in the page source" heuristic false-fails them.
    const wrong = files
      .filter((f) => !/<SheetHero\b/.test(f.source))
      .filter((f) => /mono-label-xs[^"]*"/.test(f.source))
      .filter((f) => {
        const m = /<p className="(mono-label-xs[^"]*)"/.exec(f.source);
        return m ? !/text-brand-red/.test(m[1]!) : false;
      })
      .map((f) => f.rel);
    expect(wrong, "a sheet whose first eyebrow is not the brand accent").toEqual([]);
  });
});

describe("the shared interior hero exists and is the intended default", () => {
  const sheetHero = readFileSync(
    join(process.cwd(), "components/marketing/sheet-hero.tsx"),
    "utf8",
  );

  it("states the rule it exists to enforce", () => {
    expect(sheetHero).toMatch(/homepage keeps its full-bleed/i);
  });

  it("carries the canonical hero typography the sheets are held to", () => {
    // If SheetHero's own treatment changes, the assertion above about the
    // sheets has to change with it - this is what ties them together.
    expect(sheetHero).toMatch(/leading-\[1\.05\]/);
    expect(sheetHero).toMatch(/tracking-\[-0\.01em\]/);
    expect(sheetHero).toMatch(/text-brand-red/);
  });
});
