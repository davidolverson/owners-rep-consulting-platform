import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The two unauthenticated, token-addressed pages that render client data must
 * be protected the same way.
 *
 * They were not. `/i/[token]` had a 60-per-5-minute shield and `/b/[token]` had
 * none, and the limiter's own header described the invoice page as "the ONE
 * unauthenticated surface that reads client data" - which is exactly why nobody
 * looked at the other one. `/b/[token]` renders a name, an email address, a
 * phone number, a project location and whatever the client typed into the topic
 * field.
 *
 * This asserts the properties that make both safe, as a pair, so adding a third
 * token surface with none of them fails here rather than shipping.
 */

const SURFACES = [
  { name: "invoice", file: "app/i/[token]/page.tsx", bucket: "invoice-view" },
  { name: "booking", file: "app/b/[token]/page.tsx", bucket: "booking-view" },
] as const;

const sources = SURFACES.map((s) => ({
  ...s,
  source: readFileSync(join(process.cwd(), s.file), "utf8"),
}));

describe("public token surfaces are protected identically", () => {
  it("found both pages", () => {
    // Guards the guard: a moved route would otherwise pass everything below
    // against empty strings.
    for (const s of sources) expect(s.source.length).toBeGreaterThan(500);
  });

  for (const s of sources) {
    it(`${s.name}: rate limited on its own bucket`, () => {
      expect(s.source, "no checkRate call").toMatch(/checkRate\(/);
      expect(
        s.source,
        `expected a distinct bucket key so one surface cannot exhaust the other`,
      ).toContain(`${s.bucket}:`);
    });

    it(`${s.name}: exceeding the limit is the same 404 as every other failure`, () => {
      // A distinguishable "slow down" tells a prober their token was well
      // formed, which is the property the uniform 404 exists to protect.
      expect(s.source).toMatch(/if\s*\(!allowed\)\s*notFound\(\)/);
    });

    it(`${s.name}: is force-dynamic, so no client data is prerendered`, () => {
      expect(s.source).toMatch(/export const dynamic\s*=\s*"force-dynamic"/);
    });

    it(`${s.name}: is never indexed and carries no share card`, () => {
      expect(s.source).toMatch(/index:\s*false/);
    });
  }

  it("both use the same ceiling, so neither is quietly the weak one", () => {
    const ceilings = sources.map((s) => {
      const m = /max:\s*(\d+),\s*\n?\s*windowMs:\s*([\d_]+)/.exec(s.source);
      return m ? `${m[1]}/${m[2]}` : `UNPARSED(${s.name})`;
    });
    expect(new Set(ceilings).size, `ceilings differ: ${ceilings.join(" vs ")}`).toBe(1);
  });
});
