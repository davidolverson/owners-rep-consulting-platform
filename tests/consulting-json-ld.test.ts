import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { consultingSlugs } from "@/lib/consulting";

/**
 * Structured data is only worth emitting if a validator can resolve it, and
 * `@id` resolution is PER DOCUMENT.
 *
 * Regression: every /consulting/[slug] sheet emitted a Service whose provider
 * was {"@id": ".../consulting#practice"}, but the node defining that @id -
 * ConsultingPracticeJsonLd - was rendered only by the hub. Google's Rich
 * Results Test reported the provider as an unresolved node, so the published
 * $200.00/hr rate and the four counties served were absent from exactly the
 * three pages that rank for "owner's representative Anytown".
 *
 * A source-level check because these are server components returning a <script>
 * tag: vitest runs `environment: "node"` and collects only tests/ ** / *.test.ts,
 * so a render test would need a DOM this project does not carry.
 */
function read(...segments: string[]): string {
  return readFileSync(join(process.cwd(), ...segments), "utf8");
}

const emitter = read("components", "marketing", "consulting-json-ld.tsx");
const slugPage = read("app", "(marketing)", "consulting", "[slug]", "page.tsx");
const hubPage = read("app", "(marketing)", "consulting", "page.tsx");

describe("consulting JSON-LD", () => {
  it("still points the Service at the practice by @id", () => {
    expect(emitter).toMatch(/provider:\s*\{\s*"@id":\s*PRACTICE_ID\s*\}/);
  });

  it("defines that @id on every page that emits a Service", () => {
    for (const page of [slugPage, hubPage]) {
      const emitsService = page.includes("<ConsultingServiceJsonLd");
      if (!emitsService) continue;
      expect(page).toContain("<ConsultingPracticeJsonLd");
    }
    // The slug page is the one that regressed; assert it directly rather than
    // relying on the loop above finding it.
    expect(slugPage).toContain("<ConsultingServiceJsonLd");
    expect(slugPage).toContain("<ConsultingPracticeJsonLd");
  });

  it("carries the same rate onto the practice node it puts on the service", () => {
    // Both nodes must be priced from the SAME reading. Feeding one of them a
    // constant and the other the live rate would publish two different prices
    // for one service in a single document, which is worse than either alone.
    expect(slugPage).toMatch(
      /<ConsultingPracticeJsonLd\s+hourlyRate=\{rate\.schemaPrice\}/,
    );
    expect(slugPage).toMatch(/hourlyRate=\{rate\.schemaPrice\}/);
  });

  it("prices the JSON-LD from the live rate, never a compiled constant", () => {
    // The price search engines read is the one rate claim nobody on the team
    // ever looks at in a browser, so it is the one most able to go stale
    // silently. It was RATE_SCHEMA_PRICE, a build-time constant, until
    // DEGRADED-002 was closed.
    for (const page of [slugPage, hubPage]) {
      expect(page).not.toContain("RATE_SCHEMA_PRICE");
      expect(page).toMatch(/getPublishedRate/);
    }
  });

  it("covers every published slug, because one page renders them all", () => {
    // generateStaticParams drives the routes off the same list, so a new slug
    // inherits the fix instead of needing its own.
    expect(slugPage).toContain("generateStaticParams");
    expect(consultingSlugs.length).toBeGreaterThan(0);
  });

  it("invents no rating, review or credential node", () => {
    for (const smell of [
      "AggregateRating",
      "Review",
      "award",
      "hasCredential",
    ]) {
      expect(emitter.includes(`"@type": "${smell}"`)).toBe(false);
    }
  });
});
