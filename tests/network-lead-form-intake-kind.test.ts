import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * `intakeKind` IS REQUIRED, HAS NO DEFAULT, AND IS PASSED AT EVERY CALL SITE.
 *
 * WHY A SOURCE-TEXT GUARD AND NOT A RENDER TEST.
 *
 * The defect this exists to prevent is not a rendering bug. It is a PROP
 * SIGNATURE: the retired `variant` prop was optional and defaulted to the
 * remodel arm, so `<LeadForm />` - the obvious way to render the form -
 * produced the retired intake. A remodel budget question instead of the
 * project-value band, a submit button reading "Pull Ticket", and a lead
 * stamped `leadKind: "remodel"`, filed under the wrong business line. Nothing
 * failed, because everything RAN. The single call site happened to pass
 * `variant="consulting"` explicitly, which made the wrong default unreachable
 * rather than absent - a dead branch whose default is the wrong one is not
 * dormant, it is armed.
 *
 * A render test cannot catch the reintroduction of a default: it would render
 * whatever the default produces and assert that it works. The signature is the
 * thing, so the signature is what is read. (`next dev` also cannot exercise
 * this form's buttons on this box - CSP blocks eval, so React never hydrates -
 * which is a second reason the guard is textual.)
 *
 * The sweep is anchored: it fails if it finds no call site, because a rename
 * would otherwise make "every call site passes it" true of an empty set.
 */

const FORM = join(process.cwd(), "components", "leads", "lead-form.tsx");
const SWEPT_DIRS = ["app", "components"];

/**
 * Comments quote `variant` and the old failure on purpose, and the doc block
 * on LeadIntakeKind uses the word `intakeKind` in prose. A negative assertion
 * that tripped on its own explanation teaches the next person to delete the
 * explanation, so comments come out first - the same treatment
 * tests/public-claims.test.ts gives its removal notes.
 */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

/**
 * The opening tag of a `<LeadForm ...>` element, from `<` to the `>` that
 * closes it. Brace depth and quotes are tracked so a `>` inside an attribute
 * expression or a string does not end the element early.
 */
function openingTagAt(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    else if (ch === ">" && depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

/** `<LeadForm` but not `<LeadFormSkeleton`. */
const CALL_SITE = /<LeadForm(?![A-Za-z0-9_$])/g;

type CallSite = { file: string; tag: string };

function callSites(): CallSite[] {
  return SWEPT_DIRS.flatMap((d) => walk(join(process.cwd(), d))).flatMap(
    (file) => {
      const source = code(readFileSync(file, "utf8"));
      return [...source.matchAll(CALL_SITE)].map((m) => ({
        file: file.replace(process.cwd(), "").replace(/\\/g, "/"),
        tag: openingTagAt(source, m.index),
      }));
    },
  );
}

describe("the LeadForm signature", () => {
  it("the component is where this test thinks it is", () => {
    // The anchor for every assertion in this block. A moved or renamed file
    // would make each `not.toMatch` below pass against an empty string.
    expect(existsSync(FORM), "components/leads/lead-form.tsx is missing").toBe(
      true,
    );
    expect(readFileSync(FORM, "utf8")).toContain("export function LeadForm");
  });

  it("declares intakeKind as a REQUIRED prop", () => {
    // Required in the type is what turns the old mistake into a compile error
    // at every call site instead of a wrong intake at runtime.
    expect(code(readFileSync(FORM, "utf8"))).toMatch(
      /\bintakeKind\s*:\s*\w/,
    );
  });

  it("does not make intakeKind optional", () => {
    expect(
      code(readFileSync(FORM, "utf8")),
      "intakeKind is optional again - `<LeadForm />` now type-checks",
    ).not.toMatch(/\bintakeKind\s*\?\s*:/);
  });

  it("does not give intakeKind a default value in the destructure", () => {
    /**
     * The exact shape of the old defect. `intakeKind = "consulting"` in the
     * parameter destructure restores it: the prop becomes omittable in
     * practice and the form silently renders one arm for everybody.
     *
     * Matched as `=` NOT followed by another `=`, so the legitimate
     * `intakeKind === "network"` comparison in the body is not mistaken for a
     * default. That distinction is proved in the next test.
     */
    expect(
      code(readFileSync(FORM, "utf8")),
      "intakeKind has a default value again",
    ).not.toMatch(/\bintakeKind\s*=\s*[^=]/);
  });

  it("the default detector tells a default from a comparison", () => {
    /**
     * VERIFY THE VERIFIER. The assertion above is an absence check, and the
     * naive pattern `intakeKind =` matches `intakeKind === "network"`, which
     * would have made it fail against correct code - and a guard that fails
     * correct code is how guards get deleted. So both directions are pinned.
     */
    const DEFAULT = /\bintakeKind\s*=\s*[^=]/;
    expect(DEFAULT.test('intakeKind = "consulting",'), "a real default is not detected").toBe(true);
    expect(DEFAULT.test("intakeKind = props.intakeKind"), "a real default is not detected").toBe(true);
    expect(DEFAULT.test('const isNetwork = intakeKind === "network";'), "a comparison was read as a default").toBe(false);
    expect(DEFAULT.test('intakeKind === "consulting"'), "a comparison was read as a default").toBe(false);
  });

  it("offers no remodel intake, because this site cannot create one", () => {
    // `"remodel"` remains a real lead_kind enum value - pre-spinoff rows carry
    // it and the admin filters on it. What is gone is this form's ability to
    // CREATE one, and adding the member back is what would restore it.
    expect(code(readFileSync(FORM, "utf8"))).toMatch(
      /LeadIntakeKind\s*=\s*(?:"consulting"|"network")\s*\|\s*(?:"consulting"|"network")\s*;/,
    );
  });
});

describe("every LeadForm call site passes intakeKind explicitly", () => {
  const sites = callSites();

  it("found call sites to sweep", () => {
    /**
     * ⛔ THE ANCHOR, AND THE WHOLE REASON THIS BLOCK IS NOT VACUOUS. Rename
     * the component, move it behind a wrapper, or delete the page, and
     * "every call site passes intakeKind" becomes trivially true of nothing.
     * That is the exact defect shape this file exists to guard against, one
     * level up.
     */
    expect(
      sites.length,
      "no <LeadForm call site found - the sweep is blind, not clean",
    ).toBeGreaterThan(0);
  });

  it("no call site omits it", () => {
    const missing = sites
      .filter((s) => !/\bintakeKind\s*=/.test(s.tag))
      .map((s) => `${s.file}: ${s.tag.replace(/\s+/g, " ").slice(0, 120)}`);
    expect(
      missing,
      "a <LeadForm renders without an explicit intakeKind",
    ).toEqual([]);
  });

  it("no call site supplies it only through a spread", () => {
    // `<LeadForm {...props} />` type-checks and hides which intake it renders
    // from every reader and from this sweep. The prop is required precisely so
    // it is visible at the call site.
    const spread = sites
      .filter((s) => /\{\s*\.\.\./.test(s.tag) && !/\bintakeKind\s*=/.test(s.tag))
      .map((s) => s.file);
    expect(spread, "a <LeadForm hides its intake behind a spread").toEqual([]);
  });

  it("the tag scanner reads a whole opening tag, attributes and all", () => {
    /**
     * VERIFY THE VERIFIER. If `openingTagAt` stopped at the first `>` it saw,
     * a multi-line call site would be truncated to `<LeadForm` and the sweep
     * above would report every site as missing the prop - or, with the
     * assertion inverted, would report an empty tag as compliant.
     */
    const sample = `<LeadForm\n  intakeKind="network"\n  destinations={list.filter((d) => d.published)}\n/>`;
    const tag = openingTagAt(sample, 0);
    expect(tag, "the scanner truncated at a > inside an attribute").toContain(
      "destinations",
    );
    expect(/\bintakeKind\s*=/.test(tag)).toBe(true);

    // And it must not swallow the rest of the file past the tag.
    const trailing = `<LeadForm intakeKind="consulting" />\n<OtherThing intakeKind="network" />`;
    expect(openingTagAt(trailing, 0)).not.toContain("OtherThing");
  });

  it("the call-site matcher does not mistake LeadFormSkeleton for LeadForm", () => {
    // A real name in this tree. Counting it would make the sweep assert that a
    // skeleton passes an intake prop, which is a guard that fails correct code.
    expect(CALL_SITE.test("<LeadFormSkeleton />")).toBe(false);
    CALL_SITE.lastIndex = 0;
    expect(CALL_SITE.test('<LeadForm intakeKind="network" />')).toBe(true);
    CALL_SITE.lastIndex = 0;
  });
});
