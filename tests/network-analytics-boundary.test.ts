import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  NETWORK_CTA_TYPES,
  NETWORK_KEYS,
  NETWORK_PLACEMENTS,
} from "@/lib/network";
import { describe, expect, it } from "vitest";

/**
 * THE ANALYTICS BOUNDARY IS A MOUNTING LOCATION, NOT A REQUEST.
 *
 * `/i/<token>` and `/b/<token>` are authenticated by their URL: the token in
 * the path IS the credential. Any analytics script mounted above them ships
 * that credential to a third party in the ordinary course of doing its job.
 *
 * The retired mitigation was `script.exclusions.js` plus `data-exclude="/i/*"`,
 * and it failed twice over. Plausible's current tracker no longer reads
 * `data-exclude` at all, so the attribute was ignored in silence - no console
 * warning, no failed request, full pathnames shipping while the dashboard
 * looked healthy. And even when it worked it was never a boundary: it asked
 * the VENDOR to remember not to log our credentials, in somebody else's script
 * build, with `/b/*` not even in the request.
 *
 * The boundary is now structural. `<Analytics />` mounts in
 * `app/(marketing)/layout.tsx` and NOT in `app/layout.tsx`, so the markup is
 * never emitted on `/admin/*`, `/i/*` or `/b/*`. Nothing to honour, nothing to
 * trust, nothing to regress when the vendor ships a new build.
 *
 * ⛔ BOTH HALVES ARE ASSERTED. "Not in the root layout" alone is satisfied by
 * deleting analytics entirely, and "in the marketing layout" alone is
 * satisfied by mounting it in both. Moving it back up one file is a one-line
 * change that looks like a tidy-up and re-arms the whole defect.
 */

const ROOT_LAYOUT = join(process.cwd(), "app", "layout.tsx");
const MARKETING_LAYOUT = join(process.cwd(), "app", "(marketing)", "layout.tsx");

/**
 * The removal notes in components/analytics.tsx quote `data-exclude` and
 * `script.exclusions.js` on purpose, at length, with the reasoning. A guard
 * that trips on its own explanation teaches the next person to delete the
 * explanation, so comments come out before every negative assertion - the same
 * treatment tests/public-claims.test.ts gives its removal notes.
 */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(full)) out.push(full);
  }
  return out;
}

const shipped = ["app", "components"]
  .flatMap((d) => walk(join(process.cwd(), d)))
  .map((p) => ({
    path: p.replace(process.cwd(), "").replace(/\\/g, "/"),
    raw: readFileSync(p, "utf8"),
    source: code(readFileSync(p, "utf8")),
  }));

describe("where the analytics script mounts", () => {
  it("both layouts exist and are not empty", () => {
    /**
     * THE ANCHOR. The two assertions below are "does this file mention
     * Analytics". A missing or empty file answers "no" to both, which would
     * satisfy the root-layout rule while silently failing the marketing one -
     * or, if only the first were written, would pass a repository with no
     * layouts at all.
     */
    for (const file of [ROOT_LAYOUT, MARKETING_LAYOUT]) {
      expect(existsSync(file), `${file} is missing`).toBe(true);
      expect(readFileSync(file, "utf8").trim().length).toBeGreaterThan(100);
    }
  });

  it("the ROOT layout does not mount analytics", () => {
    // Mounted here it is emitted on /admin/*, /i/<token> and /b/<token>, and
    // the token is the credential.
    expect(
      code(readFileSync(ROOT_LAYOUT, "utf8")),
      "analytics is back in the root layout - it now runs on the tokenized pages",
    ).not.toMatch(/\bAnalytics\b/);
  });

  it("the MARKETING layout does mount analytics", () => {
    // The other half. Without it, "not in the root layout" is satisfied by
    // having deleted analytics, and the boundary claim becomes untestable.
    const src = code(readFileSync(MARKETING_LAYOUT, "utf8"));
    expect(src, "the marketing layout does not import Analytics").toMatch(
      /import\s*\{[^}]*\bAnalytics\b[^}]*\}\s*from\s*["']@\/components\/analytics["']/,
    );
    expect(src, "Analytics is imported but never rendered").toMatch(
      /<Analytics\s*\/?>/,
    );
  });

  it("no OTHER file mounts it as well", () => {
    // A second mount point anywhere above the tokenized routes reopens the
    // hole while the marketing layout still looks correct.
    const mounts = shipped
      .filter(
        ({ path, source }) =>
          path !== "/app/(marketing)/layout.tsx" &&
          path !== "/components/analytics.tsx" &&
          /<Analytics\s*\/?>/.test(source),
      )
      .map(({ path }) => path);
    expect(mounts, "analytics is mounted somewhere else as well").toEqual([]);
  });
});

describe("the retired exclusion contract is gone from shipped code", () => {
  const RETIRED: [string, RegExp][] = [
    ["data-exclude", /\bdata-exclude\b/],
    ["data-include", /\bdata-include\b/],
    ["script.exclusions.js", /script\.exclusions\.js/],
  ];

  it.each(RETIRED)("no shipped source uses %s", (label, re) => {
    const offenders = shipped
      .filter(({ source }) => re.test(source))
      .map(({ path }) => path);
    expect(
      offenders,
      `${label} is back: the current tracker ignores it in silence, so it looks like a control and is not one`,
    ).toEqual([]);
  });

  it("the comment stripper is not simply blanking every file", () => {
    /**
     * VERIFY THE VERIFIER, and it matters more than usual here: the removal
     * note in components/analytics.tsx names all three retired strings, so
     * these assertions ONLY pass because comments are stripped. A stripper
     * that ate the whole file would pass them for the wrong reason forever.
     */
    const analytics = shipped.find((f) => f.path === "/components/analytics.tsx");
    expect(analytics, "components/analytics.tsx was not swept").toBeDefined();
    if (!analytics) return;

    expect(
      analytics.raw,
      "the removal note no longer explains what was retired",
    ).toMatch(/data-exclude/);
    expect(
      analytics.source,
      "the stripper removed the code as well as the comments",
    ).toMatch(/export function Analytics/);
    expect(
      analytics.source,
      "the stripper did not remove the comment that names the retired attribute",
    ).not.toMatch(/data-exclude/);
  });
});

/**
 * EVENT PROPERTIES ARE A FIXED CODE-SIDE ENUM, NEVER CMS TEXT.
 *
 * A property sourced from an editable field does two things, and the second is
 * worse than the first. It ships somebody's typed sentence into a third
 * party's dashboard - a relationship label or a price qualification about
 * another business, written to be read on this site, sent somewhere it was
 * never approved for. And it makes the property's cardinality unbounded, so
 * the dashboard stops being able to group anything and the metric that
 * justified the tracking is worthless.
 *
 * Template interpolation is the shape this arrives in: `` `${entry.title}` ``
 * in a props object is one keystroke away from correct-looking code.
 */
const ALLOWED_PROPS = ["destination_key", "placement", "cta_type"] as const;

/** Extract the balanced `{...}` block that starts at `open`. */
function braceBlock(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return source.slice(open);
}

/** Every `props: { ... }` block in a file that actually talks to analytics. */
const propBlocks = shipped
  .filter(({ source }) => /\bplausible\b|\btrackNetworkEvent\b/.test(source))
  .flatMap(({ path, source }) =>
    [...source.matchAll(/\bprops\s*:\s*\{/g)].map((m) => ({
      path,
      block: braceBlock(source, source.indexOf("{", m.index)),
    })),
  );

describe("the analytics event vocabulary", () => {
  it("found analytics property blocks to check", () => {
    /**
     * ⛔ THE ANCHOR. Everything below is a subset check or an absence check
     * over `propBlocks`. If the adapter is renamed, moved, or the matcher
     * breaks, the list empties and "no event property is CMS text" becomes
     * true of nothing.
     */
    expect(
      propBlocks.length,
      "no analytics props block found - the sweep is blind, not clean",
    ).toBeGreaterThan(0);
  });

  it("sends no property outside the fixed three", () => {
    const keys = new Set(
      propBlocks.flatMap(({ block }) =>
        [...block.matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)].map((m) => m[1]),
      ),
    );
    const extra = [...keys].filter(
      (k) => !(ALLOWED_PROPS as readonly string[]).includes(k),
    );
    expect(
      extra,
      "an analytics event carries a property that is not one of the fixed three",
    ).toEqual([]);
  });

  it("uses all three, so the allowlist is not aspirational", () => {
    // The other direction, and the positive control for the key extractor: if
    // it found nothing, the subset check above would pass on an empty set.
    const keys = new Set(
      propBlocks.flatMap(({ block }) =>
        [...block.matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)].map((m) => m[1]),
      ),
    );
    for (const prop of ALLOWED_PROPS) {
      expect(keys, `${prop} is never actually sent`).toContain(prop);
    }
  });

  it("interpolates no template literal into an event property", () => {
    // `${...}` inside a props block is a value assembled at runtime from
    // something that is not one of the three enums.
    const interpolated = propBlocks
      .filter(({ block }) => /`[^`]*\$\{/.test(block))
      .map(({ path }) => path);
    expect(
      interpolated,
      "an event property is built from a template literal - a CMS field can reach the dashboard through it",
    ).toEqual([]);
  });

  it("names its events with string literals, not template literals", () => {
    // The event NAME has the same unbounded-cardinality problem as a property,
    // and a `network_${key}_click` reads as a reasonable idea.
    const dynamic = shipped
      .filter(({ source }) => /\btrackNetworkEvent\s*\(\s*`/.test(source))
      .map(({ path }) => path);
    expect(dynamic, "an analytics event name is a template literal").toEqual([]);
  });

  it("the interpolation detector can tell a template literal from a plain string", () => {
    /**
     * VERIFY THE VERIFIER. The assertion above is negative and would pass
     * forever against a broken pattern. The first block is the shape that must
     * be caught; the second and third are correct code that must keep passing,
     * because a guard that fails correct code gets deleted.
     */
    const INTERPOLATED = /`[^`]*\$\{/;
    expect(
      INTERPOLATED.test("props: { placement: `${entry.eyebrow}` }"),
      "a CMS value interpolated into a property is not detected",
    ).toBe(true);
    expect(
      INTERPOLATED.test("props: { destination_key: props.destination_key }"),
      "correct code was flagged as interpolated",
    ).toBe(false);
    expect(
      INTERPOLATED.test('props: { cta_type: "external" }'),
      "a plain literal was flagged as interpolated",
    ).toBe(false);
  });
});

describe("the property values are the code-side enums, and the enums are bounded", () => {
  /**
   * The cardinality argument, made concrete. These three lists are the entire
   * value space any network event can carry. If one of them ever became a
   * free-text field, the dashboard could no longer group by it - and the point
   * of a fixed enum is that the bound is checkable, so it is checked.
   */
  it("every placement is a lowercase snake_case token", () => {
    const wrong = NETWORK_PLACEMENTS.filter((p) => !/^[a-z][a-z0-9_]*$/.test(p));
    expect(wrong, "a placement is not a bounded code-side token").toEqual([]);
  });

  it("every cta type is a lowercase snake_case token", () => {
    const wrong = NETWORK_CTA_TYPES.filter((c) => !/^[a-z][a-z0-9_]*$/.test(c));
    expect(wrong, "a cta type is not a bounded code-side token").toEqual([]);
  });

  it("the three property spaces are small and fixed", () => {
    // Anchors, and a bound. A destination_key space that grew past the locked
    // key list would mean the key stopped coming from lib/network.ts.
    // 5 -> 7 on 2026-08-20: partner-brokerage, partner-community.
    expect(NETWORK_KEYS.length).toBe(7);
    expect(NETWORK_PLACEMENTS.length).toBeGreaterThan(0);
    expect(NETWORK_PLACEMENTS.length).toBeLessThanOrEqual(12);
    expect(NETWORK_CTA_TYPES.length).toBeGreaterThan(0);
    expect(NETWORK_CTA_TYPES.length).toBeLessThanOrEqual(6);
  });
});
