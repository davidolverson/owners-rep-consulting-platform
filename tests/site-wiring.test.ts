import type { Metadata } from "next";
import { describe, expect, it } from "vitest";

import { metadata as consultingSuccessMeta } from "@/app/(marketing)/consulting/inquiry/success/page";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { consultingSlugs } from "@/lib/consulting";

/**
 * Crawl surface. Two mistakes are worth a test because neither is visible in a
 * browser and both are expensive:
 *
 *  - a consulting page missing from the sitemap simply never gets found, and
 *  - the tokenized client invoice page (/i/<token>) appearing in the sitemap
 *    would publish a live client's invoice link to every crawler on earth.
 */

function urls(): string[] {
  return sitemap().map((e) => e.url);
}

function paths(): string[] {
  return urls().map((u) => new URL(u).pathname);
}

describe("sitemap — consulting", () => {
  it("lists the hub and every supporting page", () => {
    const p = paths();
    for (const route of [
      "/consulting",
      "/consulting/rates",
      "/consulting/principles",
      "/consulting/partners",
      "/consulting/inquiry",
    ]) {
      expect(p, `${route} missing from the sitemap`).toContain(route);
    }
  });

  it("lists one page per consulting service, driven by the slug list", () => {
    const p = paths();
    for (const slug of consultingSlugs) {
      expect(p).toContain(`/consulting/${slug}`);
    }
  });

  it("ranks the hub and the intake at least as high as the sub-pages", () => {
    const bySlug = new Map(
      sitemap().map((e) => [new URL(e.url).pathname, e.priority ?? 0]),
    );
    expect(bySlug.get("/consulting")!).toBeGreaterThanOrEqual(
      bySlug.get("/consulting/principles")!,
    );
    expect(bySlug.get("/consulting/inquiry")!).toBeGreaterThanOrEqual(
      bySlug.get("/consulting/partners")!,
    );
  });
});

describe("sitemap — what must never appear", () => {
  it("omits the tokenized client invoice route entirely", () => {
    for (const u of urls()) {
      expect(new URL(u).pathname.startsWith("/i")).toBe(false);
    }
  });

  it("omits every confirmation page", () => {
    const p = paths();
    expect(p).not.toContain("/consulting/inquiry/success");
  });

  it("omits the admin", () => {
    for (const u of urls()) {
      expect(new URL(u).pathname.startsWith("/admin")).toBe(false);
    }
  });

  it("has no duplicate entries", () => {
    const p = paths();
    expect(new Set(p).size).toBe(p.length);
  });

  it("keeps every surviving core page", () => {
    const p = paths();
    for (const route of ["/", "/about", "/privacy", "/terms"]) {
      expect(p, `${route} was dropped from the sitemap`).toContain(route);
    }
  });
});

/**
 * Absence from the sitemap is NOT noindex. A sitemap is an invitation, never a
 * prohibition: an orphan URL still gets indexed from an inbound link, a
 * redirect chain or a browser telemetry feed. Both confirmation pages are
 * statically prerendered at crawlable URLs, so the meta tag is the only thing
 * actually keeping them out of a results page. /get-a-quote/success shipped
 * without one while its consulting twin had one, and nothing caught it because
 * the sitemap assertions above pass either way.
 */
describe("confirmation pages are noindex", () => {
  function robotsOf(meta: Metadata): { index?: boolean; follow?: boolean } {
    const r = meta.robots;
    if (r === null || r === undefined || typeof r === "string") {
      throw new Error(`Expected an object robots directive, got: ${String(r)}`);
    }
    return r;
  }

  it("keeps the consulting confirmation out of the index", () => {
    const r = robotsOf(consultingSuccessMeta);
    expect(r.index).toBe(false);
    expect(r.follow).toBe(false);
  });
});

describe("robots", () => {
  const rule = robots().rules;
  const first = Array.isArray(rule) ? rule[0]! : rule;
  const disallow = ([] as string[]).concat(first.disallow ?? []);

  it("disallows the tokenized invoice prefix", () => {
    // Advisory only - the page also exports robots: { index: false } - but this
    // stops a well-behaved crawler ever requesting a token in the first place.
    expect(disallow).toContain("/i");
    expect(disallow).toContain("/i/");
  });

  it("still disallows admin and the API", () => {
    expect(disallow).toContain("/admin");
    expect(disallow).toContain("/api");
  });

  it("does not disallow the consulting section", () => {
    for (const d of disallow) {
      expect("/consulting".startsWith(d)).toBe(false);
    }
  });
});
