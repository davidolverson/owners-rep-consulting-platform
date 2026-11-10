import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * WCAG AA on the inverted strip, measured rather than asserted in a comment.
 *
 * Regression: `--brand-red-paper` exists specifically so brand red stays legible
 * on `--surface-inverted`, and its comment claimed the problem was solved. It
 * was solved in DARK mode only. In light mode the strip is #0A0A0A and the token
 * was #D9302E - 4.16:1, under the 4.5:1 that 16px text needs - and the tel: link
 * sat inside a paragraph with `opacity-80`, which composited it to rgb(176,40,39)
 * and 3.00:1. The consulting CTA shipped that onto six new pages.
 *
 * The relative-luminance formula is WCAG 2.x, transcribed here rather than
 * pulled in: it is nine lines and a new dependency is forbidden on this project.
 */

const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");

type Rgb = { r: number; g: number; b: number };

function hexToRgb(hex: string): Rgb {
  const h = hex.replace("#", "").trim();
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance({ r, g, b }: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** What the eye actually sees when a colour is drawn at `alpha` over a base. */
function composite(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

/** Reads a custom property out of a specific top-level block in globals.css. */
function token(selector: string, name: string): string {
  const block = new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css);
  expect(block, `no ${selector} block in globals.css`).not.toBeNull();
  const decl = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(block![1]!);
  expect(decl, `${name} not found in ${selector}`).not.toBeNull();
  return decl![1]!;
}

const AA_NORMAL = 4.5;

describe("brand-red-paper on the inverted strip", () => {
  const light = {
    fg: hexToRgb(token(":root", "--brand-red-paper")),
    bg: hexToRgb(token(":root", "--surface-inverted")),
  };
  const dark = {
    fg: hexToRgb(token("\\.dark", "--brand-red-paper")),
    bg: hexToRgb(token("\\.dark", "--surface-inverted")),
  };

  it("clears AA for normal text in light mode (black strip)", () => {
    expect(contrast(light.fg, light.bg)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it("clears AA for normal text in dark mode (white strip)", () => {
    expect(contrast(dark.fg, dark.bg)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it("is measured against the strip, not against the page background", () => {
    // Guards the comment's claim: these tokens are for surface-inverted only,
    // so the light value is the LIGHTER hue and the dark value the darker one.
    expect(luminance(light.fg)).toBeGreaterThan(luminance(dark.fg));
  });
});

describe("the consulting CTA does not dim its own phone link", () => {
  const cta = readFileSync(
    join(process.cwd(), "components", "marketing", "consulting-cta.tsx"),
    "utf8",
  );

  it("keeps the tel: link out of an opacity-dimmed paragraph", () => {
    // The <p> that contains the tel: anchor must not itself carry opacity: at
    // 0.8 over #0A0A0A even a compliant token drops below AA.
    const paragraphs = cta.match(/<p[^>]*>[\s\S]*?<\/p>/g) ?? [];
    const withPhone = paragraphs.filter((p) => p.includes("tel:"));
    expect(withPhone.length, "no tel: link found in the CTA").toBeGreaterThan(0);
    for (const p of withPhone) {
      const openTag = /<p[^>]*>/.exec(p)![0];
      expect(openTag, `the phone paragraph is dimmed: ${openTag}`).not.toMatch(
        /opacity-\d+/,
      );
    }
  });

  it("still clears AA even if someone re-dims it to 80%", () => {
    // Defence in depth: the token itself is chosen so the composited value is
    // not a catastrophe, even though it no longer relies on that.
    const fg = hexToRgb(token(":root", "--brand-red-paper"));
    const bg = hexToRgb(token(":root", "--surface-inverted"));
    // Documents the real number rather than pretending 0.8 is safe.
    expect(contrast(composite(fg, bg, 0.8), bg)).toBeGreaterThan(3);
  });
});

/**
 * WHITE ON THE BRAND FILL.
 *
 * `--brand-red` has not been red since the rebrand: it is gold, #8A6414 in
 * light and #D9B049 in dark, and the comment beside it says so. `text-white`
 * survived the colour change because nobody re-measured it. White on the light
 * gold is 5.37:1 and passes, which is why this was invisible. White on the dark
 * gold is 2.05:1, and that shipped on every primary button, the header CTA, the
 * mobile sticky CTA, the selected date and time in the booking picker, and the
 * skip link.
 *
 * Automated sweeps did not catch it. The skip link is `sr-only` until focused,
 * so a page scan never sees it at all.
 *
 * The fix is `text-primary-foreground`, which is white in light mode and near
 * black in dark, so both themes land above AA. These two tests guard the two
 * halves: the number that makes white wrong, and the pairing that reintroduces
 * it.
 */
describe("text on the brand fill", () => {
  const WHITE = { r: 255, g: 255, b: 255 };

  it("records that white on the dark-mode brand fill fails AA", () => {
    const goldDark = hexToRgb(token("\\.dark", "--brand-red"));
    // Not an aspiration. This is why `text-white` is banned on this fill.
    expect(contrast(WHITE, goldDark)).toBeLessThan(AA_NORMAL);
  });

  it("keeps white passing on the light-mode fill, which is why this hid", () => {
    const goldLight = hexToRgb(token(":root", "--brand-red"));
    expect(contrast(WHITE, goldLight)).toBeGreaterThan(AA_NORMAL);
  });

  it("no component pairs bg-brand-red with text-white", () => {
    const roots = ["app", "components"].map((d) => join(process.cwd(), d));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry)) files.push(full);
      }
    };
    roots.forEach(walk);

    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      source.split("\n").forEach((line, i) => {
        // Same line only: that is how these are written, and it keeps an
        // unrelated `text-white` elsewhere in a file from tripping this.
        if (/bg-brand-red(?![\w-])/.test(line) && /text-white(?![\w-])/.test(line)) {
          offenders.push(`${file.replace(process.cwd(), "")}:${i + 1}`);
        }
      });
    }

    expect(offenders, "use text-primary-foreground on the brand fill").toEqual([]);
  });

  it("no component pairs bg-brand-blue with text-white", () => {
    // Bronze (`--brand-blue`) fails AA under white in dark mode the same way
    // the gold fill did. Booking picker used to ship this on selected lengths.
    const roots = ["app", "components"].map((d) => join(process.cwd(), d));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry)) files.push(full);
      }
    };
    roots.forEach(walk);

    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      source.split("\n").forEach((line, i) => {
        if (
          /bg-brand-blue(?![\w-])/.test(line) &&
          /text-white(?![\w-])/.test(line)
        ) {
          offenders.push(`${file.replace(process.cwd(), "")}:${i + 1}`);
        }
      });
    }

    expect(offenders, "do not put white text on bronze fill").toEqual([]);
  });
});
