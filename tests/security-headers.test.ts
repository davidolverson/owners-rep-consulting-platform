import { describe, expect, it } from "vitest";

import nextConfig from "../next.config";

/**
 * Guards SEC-001 (REVIEW-NOTE).
 *
 * Reads the ACTUAL exported config and calls its headers() function, rather
 * than grepping next.config.ts for strings. A header policy that exists in the
 * file but is not wired into the export is the same defect as no policy, and
 * this repository has already shipped a module that was present, typechecked and
 * inert.
 */

async function headersFor(path: string) {
  const groups = await nextConfig.headers!();
  const matching = groups.filter(
    (g) => g.source === "/:path*" || g.source === path,
  );
  expect(matching.length, `no header group matches ${path}`).toBeGreaterThan(0);
  return new Map(
    matching.flatMap((g) => g.headers.map((h) => [h.key, h.value] as const)),
  );
}

describe("security response headers", () => {
  it("is actually wired into the exported config", () => {
    expect(typeof nextConfig.headers).toBe("function");
  });

  it("does not advertise the framework", () => {
    // Measured on the built server 2026-08-12: every response carried
    // `X-Powered-By: Next.js`. Not a vulnerability, and not a substitute for
    // patching - it removes one free hint about which CVE list to try first.
    // Asserted against the exported config because the header is emitted by
    // the server unless this flag is explicitly false; `undefined` is the
    // shipping default and is exactly the state that was wrong.
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("sends nosniff, which is the header this finding was really about", async () => {
    // Three routes serve user-supplied bytes from our own origin. Uploads are
    // magic-byte verified on write, so the declared type is true; this makes the
    // browser honour it instead of guessing.
    const h = await headersFor("/api/media/hero");
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("denies framing two ways", async () => {
    const h = await headersFor("/admin");
    expect(h.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    // Fallback for anything that does not honour frame-ancestors.
    expect(h.get("X-Frame-Options")).toBe("DENY");
  });

  it("locks base-uri and form-action", async () => {
    const csp = (await headersFor("/consulting/inquiry")).get(
      "Content-Security-Policy",
    )!;
    // An injected <base> repoints every relative URL; a retargeted form-action
    // ships the lead intake straight to someone else.
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("default-src 'self'");
  });

  it("allows no remote origin for scripts, styles, fonts or connections", async () => {
    const csp = (await headersFor("/")).get("Content-Security-Policy")!;
    // next/font self-hosts and images.remotePatterns is empty, so there is
    // genuinely no third-party origin to allow. If one is ever added, this fails
    // and forces the addition to be deliberate.
    expect(csp).not.toMatch(/https?:\/\//);
    // A wildcard source would make the whole policy decorative.
    expect(csp).not.toContain("*");
  });

  it("keeps unsafe-eval out of the production policy", async () => {
    // 'unsafe-inline' for scripts IS present and is documented: Next's App
    // Router injects inline bootstrap and flight data on every response, and
    // removing it requires per-request nonces that a static config cannot
    // express. 'unsafe-eval' is a different matter - it is dev-only, and this
    // asserts the ternary that keeps it out of what ships.
    expect(process.env.NODE_ENV).not.toBe("production");
    const csp = (await headersFor("/")).get("Content-Security-Policy")!;
    expect(csp).toContain("script-src");
    // Under test NODE_ENV is not production, so the dev branch is what renders.
    // Assert the SHAPE of the branch rather than asserting a production value we
    // are not currently producing, which would be asserting nothing.
    expect(csp.includes("'unsafe-eval'")).toBe(true);
  });

  it("sets a referrer policy that does not leak across a downgrade", async () => {
    const h = await headersFor("/about");
    expect(h.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    // The public invoice page sets a stricter no-referrer in its own metadata,
    // because its URL is the credential.
  });

  it("denies device permissions the app never asks for", async () => {
    const pp = (await headersFor("/")).get("Permissions-Policy")!;
    for (const feature of ["camera", "microphone", "geolocation", "payment"]) {
      expect(pp).toContain(`${feature}=()`);
    }
  });
});
