import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * DEGRADED-002, kept honest by a test instead of by a comment. NOW CLOSED.
 *
 * `updateHourlyRate` calls `revalidatePath()` on nine surfaces. A reader
 * reasonably concludes from that list that changing the rate in the admin panel
 * updates the public pages. For a long time it did not: every public rate claim
 * was a compile-time constant, so those pages re-rendered the same number they
 * had before, and the comment above the list asserted the opposite - which is
 * precisely how a known gap stops being checked.
 *
 * The page layer is wired now, so the fourth assertion below is INVERTED from
 * what it was: it used to record that no public page read the live rate, and it
 * now requires that at least one does. That flip is the whole design. The old
 * version said in its own body "if this starts failing, DEGRADED-002 may be
 * closed; delete this assertion and say so in the record" - and it did fail, on
 * the commit that closed it.
 *
 * Four things are asserted:
 *
 *  1. The list is complete, so no rate-bearing page is left un-revalidated.
 *  2. Every revalidated path maps to a real page file.
 *  3. Any page that reads the rate from the database is force-dynamic. A page
 *     that reads a live value and is still prerendered freezes that value at
 *     build time with nothing failing - the exact silent failure the original
 *     comment claimed to be guarding against.
 *  4. The wiring is still there at all.
 */

const ACTION = readFileSync(
  join(process.cwd(), "lib/actions/settings.ts"),
  "utf8",
);

/** The public paths `revalidateRateSurfaces()` touches, read from the source. */
const revalidated = [...ACTION.matchAll(/revalidatePath\("([^"]+)"\)/g)]
  .map((m) => m[1]!)
  .filter((p) => !p.startsWith("/admin"));

/** Where each public path's page file lives. */
const PAGE_FILES: Record<string, string> = {
  "/": "app/(marketing)/page.tsx",
  "/about": "app/(marketing)/about/page.tsx",
  "/consulting": "app/(marketing)/consulting/page.tsx",
  "/consulting/rates": "app/(marketing)/consulting/rates/page.tsx",
  "/consulting/inquiry": "app/(marketing)/consulting/inquiry/page.tsx",
  "/consulting/schedule": "app/(marketing)/consulting/schedule/page.tsx",
  // The three service pages are one dynamic segment.
  "/consulting/consultation": "app/(marketing)/consulting/[slug]/page.tsx",
  "/consulting/coaching": "app/(marketing)/consulting/[slug]/page.tsx",
  "/consulting/project-management":
    "app/(marketing)/consulting/[slug]/page.tsx",
};

describe("rate revalidation says only what is true", () => {
  it("found the revalidated public surfaces", () => {
    // Guards the guard: a refactor of revalidateRateSurfaces would empty this.
    expect(revalidated.length).toBeGreaterThanOrEqual(8);
  });

  it("every revalidated path maps to a real page file", () => {
    const missing = revalidated.filter(
      (p) => !PAGE_FILES[p] || !existsSync(join(process.cwd(), PAGE_FILES[p]!)),
    );
    expect(
      missing,
      "revalidatePath points at a route with no page file - the list has drifted",
    ).toEqual([]);
  });

  it("a page that reads the live rate is force-dynamic", () => {
    const frozen: string[] = [];
    for (const path of revalidated) {
      const file = PAGE_FILES[path];
      if (!file) continue;
      const source = readFileSync(join(process.cwd(), file), "utf8");
      const readsLiveRate = /getPublishedRate|readPublishedRate/.test(source);
      const isDynamic = /export const dynamic\s*=\s*"force-dynamic"/.test(
        source,
      );
      if (readsLiveRate && !isDynamic) frozen.push(`${path} (${file})`);
    }
    expect(
      frozen,
      "reads the rate from the database but is prerendered, so the value freezes at build time",
    ).toEqual([]);
  });

  it("revalidating actually changes something, because the pages read the rate", () => {
    // The inverted assertion. revalidatePath() on a page that renders a
    // compile-time constant is a no-op dressed as a mechanism: it succeeds,
    // logs nothing, and republishes the identical number. Requiring a real
    // reader is what makes the nine revalidatePath calls above mean anything.
    const readers = revalidated.filter((path) => {
      const file = PAGE_FILES[path];
      if (!file) return false;
      return /getPublishedRate|readPublishedRate/.test(
        readFileSync(join(process.cwd(), file), "utf8"),
      );
    });
    expect(
      readers.length,
      "no revalidated page reads the live rate - revalidateRateSurfaces() is inert again (DEGRADED-002)",
    ).toBeGreaterThan(0);
  });

  it("every revalidated page reads the rate, not just one of them", () => {
    // Stronger than "at least one": a page left on a constant is a surface that
    // keeps advertising the old price while its neighbours move, which reads to
    // a prospect as two different prices for the same service.
    const stale: string[] = [];
    for (const path of revalidated) {
      const file = PAGE_FILES[path];
      if (!file) continue;
      const source = readFileSync(join(process.cwd(), file), "utf8");
      if (!/getPublishedRate|readPublishedRate/.test(source)) stale.push(path);
    }
    expect(
      stale,
      "revalidated but still renders a compiled rate, so the revalidation cannot change it",
    ).toEqual([]);
  });
});
