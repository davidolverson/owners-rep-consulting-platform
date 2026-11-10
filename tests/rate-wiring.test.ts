import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Structural guards on how the rate is wired, not on what it renders.
 *
 * Both defects these cover are invisible in a browser. A rate-bearing page
 * that loses `force-dynamic` still shows a correct price - the one baked in at
 * build time, forever. A form that falls back to the coded constant still
 * shows a plausible rate - one nobody approved. Neither throws, neither logs,
 * and both put a wrong number in front of a client.
 */

function read(...parts: string[]): string {
  return readFileSync(join(process.cwd(), ...parts), "utf8");
}

/**
 * The same file with comments removed.
 *
 * Every negative assertion below has to run against this rather than the raw
 * text: these files carry comments explaining why the banned identifier was
 * removed, and a guard that trips on its own explanation teaches the next
 * person to delete the explanation.
 */
function code(...parts: string[]): string {
  return read(...parts)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Every route that states the price. Adding a rate-bearing page means adding
 * it here; that is the point of the list.
 */
const RATE_BEARING_PAGES = [
  ["app", "(marketing)", "page.tsx"],
  ["app", "(marketing)", "about", "page.tsx"],
  ["app", "(marketing)", "consulting", "page.tsx"],
  ["app", "(marketing)", "consulting", "[slug]", "page.tsx"],
  ["app", "(marketing)", "consulting", "rates", "page.tsx"],
  ["app", "(marketing)", "consulting", "inquiry", "page.tsx"],
  ["app", "(marketing)", "consulting", "schedule", "page.tsx"],
  ["app", "b", "[token]", "page.tsx"],
  ["app", "admin", "(protected)", "settings", "page.tsx"],
];

describe("rate-bearing pages are dynamic", () => {
  it.each(RATE_BEARING_PAGES)("%s exports force-dynamic", (...parts) => {
    expect(read(...parts)).toMatch(
      /export const dynamic\s*=\s*["']force-dynamic["']/,
    );
  });

  it("reads the rate through the gateway rather than a constant", () => {
    for (const parts of RATE_BEARING_PAGES) {
      expect(read(...parts)).toMatch(/getPublishedRate|readPublishedRate/);
      expect(code(...parts)).not.toContain("DEFAULT_HOURLY_RATE_CENTS");
    }
  });
});

describe("the root layout stays rate-free", () => {
  /**
   * Root metadata applies to every route. Reading the database there would
   * drag /terms, /privacy, the sitemap and robots dynamic for a description
   * string no page uses.
   */
  it("does not quote a price in metadata", () => {
    const src = code("app", "layout.tsx");
    expect(src).not.toContain("DEFAULT_HOURLY_RATE_CENTS");
    expect(src).not.toMatch(/getPublishedRate|RATE_DISPLAY/);
    expect(src).not.toMatch(/\$\d{2,}/);
  });
});

describe("degraded mode cannot price a commitment", () => {
  const newEngagementPage = code(
    "app",
    "admin",
    "(protected)",
    "clients",
    "[id]",
    "engagements",
    "new",
    "page.tsx",
  );
  const engagementForm = code("components", "invoicing", "engagement-form.tsx");

  /**
   * The screen where a rate becomes a binding engagement is the one place a
   * fallback is not good enough: the value is saved, billed, and printed on a
   * client's invoice.
   */
  it("gates the new-engagement default on a confirmed reading", () => {
    expect(newEngagementPage).toContain("readPublishedRate");
    expect(newEngagementPage).toMatch(/isConfirmed\s*\?/);
    expect(newEngagementPage).toMatch(/:\s*null/);
    // getHourlyRateCents would hand back the fallback with no way to tell.
    expect(newEngagementPage).not.toContain("getHourlyRateCents(");
  });

  it("keeps a second, invisible rate source out of the form", () => {
    expect(engagementForm).not.toContain("DEFAULT_HOURLY_RATE_CENTS");
    expect(engagementForm).toMatch(/defaultRateCents\?:\s*number \| null/);
  });

  it("leaves the field empty rather than prefilling an unconfirmed number", () => {
    expect(engagementForm).toMatch(/defaultRateCents == null \? "" :/);
  });
});

/**
 * REVIEW-NOTE criterion 7: an existing engagement keeps its saved rate and
 * an issued invoice keeps its snapshots when the published rate later moves.
 *
 * The guarantee is structural, and asserting it that way is stronger than any
 * example: the pricing path has no way to reach the live setting at all.
 * buildInvoiceLines prices from the rate stored on each time entry's
 * engagement, the invoice actions snapshot at issue time, and none of them can
 * see getPublishedRate. A change to the rate therefore cannot reach work that
 * was already priced, because there is no edge in the graph to carry it.
 */
describe("a rate change cannot reach work already priced", () => {
  const PRICING_MODULES = [
    ["lib", "invoicing", "math.ts"],
    ["lib", "invoicing", "status.ts"],
    ["lib", "invoicing", "numbering.ts"],
    ["lib", "actions", "invoices.ts"],
    ["lib", "actions", "time-entries.ts"],
    ["lib", "actions", "engagements.ts"],
  ];

  it.each(PRICING_MODULES)("%s never reads the live rate", (...parts) => {
    const src = code(...parts);
    expect(src).not.toMatch(/getPublishedRate|readPublishedRate|getHourlyRateCents/);
    expect(src).not.toContain("@/lib/queries/settings");
  });

  it("keeps the settings gateway out of the whole invoicing directory", () => {
    const dir = join(process.cwd(), "lib", "invoicing");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      expect(code("lib", "invoicing", file)).not.toContain(
        "@/lib/queries/settings",
      );
    }
  });
});
