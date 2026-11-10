import { describe, expect, it } from "vitest";

import { stickyCtaFor } from "@/components/marketing/mobile-sticky-cta";
import { consultingSlugs } from "@/lib/consulting";

/**
 * The mobile bar is fixed over every page on a phone, and it is the only CTA a
 * thumb can reach without scrolling. This site has one funnel now (book an
 * hour), so the bar always points at the calendar except over the forms it
 * would duplicate or the operator UI.
 */
describe("mobile sticky CTA routing", () => {
  it("sends every page at the calendar", () => {
    const pages = [
      "/",
      "/about",
      "/consulting",
      "/consulting/rates",
      "/consulting/principles",
      "/consulting/partners",
      ...consultingSlugs.map((slug) => `/consulting/${slug}`),
    ];
    for (const path of pages) {
      const cta = stickyCtaFor(path);
      expect(cta, `${path} renders no bar`).not.toBeNull();
      expect(cta!.href, `${path} points at the wrong funnel`).toBe(
        "/consulting/schedule",
      );
      expect(cta!.label).toBe("Book a Time");
    }
  });

  it("never renders over a form, the calendar, or the client's own booking page", () => {
    expect(stickyCtaFor("/consulting/inquiry")).toBeNull();
    expect(stickyCtaFor("/consulting/inquiry?ref=consulting")).toBeNull();
    expect(stickyCtaFor("/consulting/inquiry/success")).toBeNull();
    expect(stickyCtaFor("/consulting/schedule")).toBeNull();
    expect(stickyCtaFor("/b/abc")).toBeNull();
  });

  it("never renders in the operator UI", () => {
    expect(stickyCtaFor("/admin")).toBeNull();
    expect(stickyCtaFor("/admin/invoices/abc")).toBeNull();
    expect(stickyCtaFor("/admin/calendar")).toBeNull();
  });

  it("uses plain hyphens in the accessible names, per the pinned convention", () => {
    for (const path of ["/", "/consulting"]) {
      expect(stickyCtaFor(path)!.ariaLabel).not.toMatch(/[–—]/);
    }
  });

  it("keeps the accessible name starting with the visible label", () => {
    // WCAG 2.5.3: the accessible name must contain the visible text.
    for (const path of ["/", "/consulting"]) {
      const cta = stickyCtaFor(path)!;
      expect(cta.ariaLabel.startsWith(cta.label)).toBe(true);
    }
  });
});
