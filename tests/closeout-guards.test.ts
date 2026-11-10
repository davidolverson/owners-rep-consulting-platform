import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

import {
  asciiFallbackName,
  contentDisposition,
} from "@/lib/content-disposition";

/**
 * Guards for the closeout batch: G-001, AUTH-001, AUTH-003 and SUPPLY-001.
 *
 * G-002 and DEGRADE-002 are behavioural and covered where they live
 * (scripts/verify-invoice-payment-race.sh style / the degraded-availability
 * suite); what is asserted here is the part a unit test can actually prove.
 */

/**
 * Source with comments removed.
 *
 * ⛔ USE THIS FOR ANY "the code must NOT contain X" ASSERTION. Three separate
 * guards in this repository have now failed because they matched the banned
 * identifier inside the comment EXPLAINING why it is banned. A mention is not a
 * call site, and a test that cannot tell them apart is asserting the wrong
 * thing in the most confusing possible way.
 */
function codeOf(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

// ---------------------------------------------------------------------------
// G-001 - Content-Disposition must survive a filename Node cannot put in a header
// ---------------------------------------------------------------------------

describe("G-001 Content-Disposition handles names outside Latin-1", () => {
  /**
   * The fallback keeps the EXTENSION and substitutes the unrepresentable
   * characters, rather than collapsing to a generic name. That is deliberate:
   * the real name travels in `filename*`, and preserving `.pdf` is what makes
   * the saved file open in the right application. "download" is only the last
   * resort for a name with nothing ASCII left at all.
   *
   * An emoji is a surrogate PAIR, so it becomes two underscores. Noted because
   * the first draft of this test asserted one and was wrong.
   */
  const CASES = [
    ["reçu.pdf", "re_u.pdf"],
    ["счёт.pdf", "____.pdf"],
    ["请款单.pdf", "___.pdf"],
    ["invoice 🧾.pdf", "invoice __.pdf"],
    ['ev"il.pdf', "evil.pdf"],
    ["back\\slash.pdf", "backslash.pdf"],
    ["счёт", "download"], // nothing ASCII survives, not even an extension
  ] as const;

  it.each(CASES)("%s -> ascii fallback %s", (input, expected) => {
    expect(asciiFallbackName(input)).toBe(expected);
  });

  it("emits BOTH the ascii fallback and the RFC 5987 form", () => {
    const h = contentDisposition("inline", "reçu.pdf");
    expect(h).toContain('filename="re_u.pdf"');
    expect(h).toContain("filename*=UTF-8''re%C3%A7u.pdf");
    expect(h.startsWith("inline;")).toBe(true);
  });

  it("THE POINT: the result is a header value Node will actually accept", () => {
    // This is the assertion that maps to the defect. Constructing a Response
    // with a raw non-Latin-1 header value throws ERR_INVALID_CHAR, which is how
    // a successfully uploaded receipt became a 500.
    for (const [name] of CASES) {
      expect(
        () => new Response("x", { headers: { "Content-Disposition": contentDisposition("inline", name) } }),
        `header for ${name} was rejected`,
      ).not.toThrow();
    }
    // Verify-the-verifier: the OLD expression must actually fail this test, or
    // it is proving nothing about the fix.
    expect(
      () => new Response("x", { headers: { "Content-Disposition": 'inline; filename="счёт.pdf"' } }),
      "the pre-fix expression should have thrown - if it does not, this guard is vacuous",
    ).toThrow();
  });

  it("strips CR and LF, so a filename cannot become a second header", () => {
    const h = contentDisposition("inline", "a\r\nX-Injected: yes.pdf");
    expect(h).not.toMatch(/[\r\n]/);
  });
});

// ---------------------------------------------------------------------------
// AUTH-001 / AUTH-003 / SUPPLY-001 - configuration that must not silently revert
// ---------------------------------------------------------------------------

describe("AUTH-001 the session cookie cache stays off", () => {
  it("cookieCache is not enabled", () => {
    const src = readFileSync("lib/auth/server.ts", "utf8");
    // Measured: with it on, zero rows in the session table still served /admin.
    expect(src).toMatch(/cookieCache:\s*\{\s*enabled:\s*false/);
    expect(src).not.toMatch(/enabled:\s*true,\s*\n\s*maxAge/);
  });
});

describe("AUTH-003 the login redirect carries no unconsumed next parameter", () => {
  it("proxy.ts does not set one", () => {
    const src = readFileSync("proxy.ts", "utf8");
    expect(src).not.toMatch(/searchParams\.set\(\s*["']next["']/);
  });

  it("and nothing has started consuming one either", () => {
    // If someone implements it, this fails and they have to come read the
    // comment in proxy.ts about validating it at the point of USE.
    const login = readFileSync("app/admin/(public)/login/page.tsx", "utf8");
    expect(login).not.toMatch(/searchParams/);
  });
});

describe("SUPPLY-001 the npm that writes the lockfile is pinned", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));

  it("packageManager pins an npm 10 line", () => {
    expect(pkg.packageManager).toMatch(/^npm@10\.\d+\.\d+$/);
  });

  it("engines refuses an npm major that writes an uninstallable lockfile", () => {
    expect(pkg.engines?.npm).toBeDefined();
    expect(pkg.engines.npm).toContain("<11");
  });

  it("the pin agrees with the Dockerfile's Node line", () => {
    // The three that must stay in step: this file, ARG NODE_VERSION, and the
    // workflow's node-version. Drift between them is the whole finding.
    const dockerfile = readFileSync("Dockerfile", "utf8");
    const node = dockerfile.match(/ARG NODE_VERSION=([\d.]+)/)?.[1];
    expect(node, "Dockerfile has no ARG NODE_VERSION").toBeDefined();
    const ci = readFileSync(".github/workflows/ci.yml", "utf8");
    expect(ci, "workflow node-version drifted from the Dockerfile").toContain(
      `node-version: ${node}`,
    );
    expect(pkg.engines.node).toContain(node!);
  });
});

// ---------------------------------------------------------------------------
// HSTS-001 / DEGRADED-003
// ---------------------------------------------------------------------------

describe("HSTS-001 the app emits Strict-Transport-Security", () => {
  const cfg = readFileSync("next.config.ts", "utf8");

  it("sends the header at all", () => {
    // Measured absent on the live apex AND www on 2026-08-12. The http->https
    // 302 that exists today IS the strip window this closes.
    expect(cfg).toContain('key: "Strict-Transport-Security"');
    expect(cfg).toMatch(/max-age=\d{7,}/);
  });

  it("does NOT quietly acquire preload", () => {
    // Preload is a browser-binary commitment that takes months to undo. If it
    // is ever wanted it should be a deliberate, discussed change - not
    // something that appears in a diff nobody read.
    expect(cfg).not.toMatch(/Strict-Transport-Security[\s\S]{0,200}preload/);
  });
});

describe("DEGRADED-003 a priced engagement is not seeded from an unconfirmed rate", () => {
  const PATH = "app/admin/(protected)/clients/[id]/engagements/new/page.tsx";
  const page = readFileSync(PATH, "utf8");
  const code = codeOf(PATH);

  it("reads the gateway, not the confidence-discarding shortcut", () => {
    expect(code).toContain("readPublishedRate");
    expect(code, "getHourlyRateCents throws away isConfirmed").not.toContain(
      "getHourlyRateCents",
    );
    // Verify-the-verifier: the stripper must have removed something, and the
    // explanation of WHY the shortcut is wrong must still be in the file.
    expect(page.length).toBeGreaterThan(code.length);
    expect(page).toContain("getHourlyRateCents");
  });

  it("passes null rather than a number it cannot stand behind", () => {
    expect(page).toMatch(/isConfirmed\s*\?\s*rate\.rate\.cents\s*:\s*null/);
  });

  it("and says so, rather than failing silently", () => {
    expect(page).toContain('role="alert"');
    expect(page).toContain("could not be confirmed");
  });
});
