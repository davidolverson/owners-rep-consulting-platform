import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The remodel brand is gone. Nothing shipped may still speak it.
 *
 * WHY THIS EXISTS SEPARATELY FROM tests/no-quote-funnel-copy.test.ts
 * That test bans a list of quote PHRASINGS, and a list only ever catches the
 * phrasings somebody thought of. It did not catch "Quote inside one business
 * day" in the lead form, because that exact string was not on the list.
 *
 * So this one goes after the two things that are structural rather than
 * phrasal, and therefore enumerable without guessing:
 *
 *   1. THE RETIRED CTA. This site's call to action is "Book a Time". The
 *      remodel site's was "Pull a Ticket". Any surviving instance is the old
 *      brand talking.
 *   2. LINKS TO ROUTES THAT NO LONGER EXIST. The 2026-08-05 spinoff deleted
 *      the whole remodel catalog. A link to one is a guaranteed 404, and the
 *      route table cannot tell you about it because the link is a string.
 *
 * BOTH WERE FOUND LIVE ON 2026-08-12, seven days after the spinoff:
 *   - app/error.tsx told every user who hit an error to "head back to the
 *     homepage and pull a ticket the normal way". An error boundary is the one
 *     page nobody walks during a redesign - you have to make something throw to
 *     see it. Its sibling /not-found had been corrected at the time.
 *   - components/leads/lead-form.tsx shipped a whole `variant="remodel"` arm,
 *     AND DEFAULTED TO IT, whose submit button read "Pull Ticket →".
 *
 * ⛔ COMMENTS ARE STRIPPED FIRST. Several files now explain why the retired
 * string was removed, and a guard that trips on its own explanation teaches the
 * next person to delete the explanation.
 */

/**
 * ⛔ `lib` IS IN THIS LIST DELIBERATELY.
 *
 * tests/no-quote-funnel-copy.test.ts sweeps only `app` and `components`,
 * because the quote copy it was written for was hardcoded in JSX. But the
 * content modules, the three notify/email modules and the invoicing constants
 * all live in `lib`, and they are the surfaces that reach a client by EMAIL -
 * the one place a stale string cannot be corrected after the fact.
 */
const ROOTS = ["app", "components", "lib"];

/** The retired remodel CTA, in every spacing/casing it ever shipped as. */
const RETIRED_CTA = /pull\s+(a\s+)?ticket/i;

/**
 * Routes deleted in the consulting-only spinoff. Every one 404s today.
 * Matched as a link target, not as a bare substring: "/work" must not fire on
 * the word "workflow", and "/faq" must not fire inside "/faqs-archive".
 */
const DEAD_ROUTES = [
  "/services",
  "/work",
  "/cost-guides",
  "/for-realtors",
  "/blog",
  "/areas",
  "/get-a-quote",
  "/process",
  "/faq",
  "/service-area",
];

/** href="/dead" or href={`/dead/${x}`} or router.push("/dead"). */
function deadRouteLink(route: string): RegExp {
  const escaped = route.replace(/\//g, "\\/");
  return new RegExp(`["'\`]${escaped}(?=["'\`/?#])`);
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(full)) out.push(full);
  }
  return out;
}

/** File contents with block and line comments removed. */
function codeOf(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function rel(file: string): string {
  return file.slice(process.cwd().length + 1).replace(/\\/g, "/");
}

describe("the retired remodel brand is not still shipping", () => {
  const files = ROOTS.flatMap((r) => walk(join(process.cwd(), r)));

  it("scans a believable number of files", () => {
    // Guards the guard: a broken walk() returning [] passes everything below.
    expect(files.length).toBeGreaterThan(40);
  });

  it('no shipped file renders the retired "Pull a Ticket" CTA', () => {
    const offenders = files
      .filter((f) => RETIRED_CTA.test(codeOf(f)))
      .map(rel);
    expect(
      offenders,
      'the CTA on this site is "Book a Time". "Pull a Ticket" was the remodel brand',
    ).toEqual([]);
  });

  it("no shipped file links to a route the spinoff deleted", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const code = codeOf(file);
      for (const route of DEAD_ROUTES) {
        if (deadRouteLink(route).test(code)) {
          offenders.push(`${rel(file)} -> ${route}`);
        }
      }
    }
    expect(offenders, "links to a route that 404s since 2026-08-05").toEqual([]);
  });

  it("the lead form can only produce a consulting lead", () => {
    // The specific regression: `variant` defaulted to "remodel", so rendering
    // <LeadForm /> the obvious way filed the lead under the wrong business line
    // and asked a remodel budget question. "remodel" is still a valid lead_kind
    // for pre-spinoff ROWS - what must not come back is the ability to CREATE
    // one from this site.
    const form = codeOf("components/leads/lead-form.tsx");

    /**
     * ⚠️ REWRITTEN 2026-08-20, AND THE REWRITE IS THE POINT.
     *
     * This asserted the literal `leadKind: "consulting"`. That was the whole
     * truth while there was one intake, and it broke the moment a second
     * honest one arrived - the form now assigns
     * `isNetwork ? "network" : "consulting"`, which satisfies the RULE and
     * fails the SENTENCE. A guard that fails for the wrong reason gets
     * "fixed" by whoever is in a hurry, and the cheapest fix is deletion.
     *
     * So assert the rule instead: enumerate every value this file can put in
     * `leadKind`, and require all of them to be an intake this site is
     * allowed to create. A third intake added later passes only if it is
     * added to the allowlist below, deliberately.
     */
    const ALLOWED_INTAKES = ["consulting", "network"];
    const assigned = [...form.matchAll(/leadKind:\s*([^,\n]+)/g)].map((m) =>
      m[1]!.trim(),
    );

    // Anchor. Every loop below passes vacuously on an empty match set, so a
    // renamed prop must fail here rather than silently proving nothing.
    expect(
      assigned.length,
      "no leadKind assignment found - did the prop get renamed?",
    ).toBeGreaterThan(0);

    for (const expression of assigned) {
      const literals = [...expression.matchAll(/["']([a-z_]+)["']/g)].map(
        (m) => m[1]!,
      );
      expect(
        literals.length,
        `leadKind is assigned from \`${expression}\`, which names no literal kind - it cannot be checked here`,
      ).toBeGreaterThan(0);
      for (const literal of literals) {
        expect(
          ALLOWED_INTAKES,
          `the lead form can create a "${literal}" lead`,
        ).toContain(literal);
      }
    }

    expect(form).not.toMatch(/variant\s*=\s*["']remodel["']/);
    expect(form).not.toMatch(/leadKind:\s*variant/);
  });

  it("the detectors actually fire on the strings they are meant to catch", () => {
    // Verify-the-verifier. Every assertion above passes trivially if these
    // patterns match nothing, and the dead-route regex is fiddly enough that
    // it earned its own control.
    expect(RETIRED_CTA.test("and pull a ticket the normal way")).toBe(true);
    expect(RETIRED_CTA.test("Pull Ticket →")).toBe(true);
    expect(RETIRED_CTA.test("Book a Time →")).toBe(false);

    expect(deadRouteLink("/get-a-quote").test('href="/get-a-quote"')).toBe(true);
    expect(
      deadRouteLink("/get-a-quote").test('href="/get-a-quote?ref=realtor"'),
    ).toBe(true);
    expect(deadRouteLink("/work").test('href="/work/kitchen"')).toBe(true);

    // And must NOT fire on a live route that merely starts the same way.
    expect(deadRouteLink("/faq").test('href="/consulting/rates"')).toBe(false);
    expect(deadRouteLink("/work").test('"workflowState"')).toBe(false);
    expect(deadRouteLink("/services").test('href="/consulting"')).toBe(false);
  });
});
