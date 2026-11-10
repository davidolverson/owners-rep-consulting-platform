import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * EVERY NEW-TAB LINK ON A NETWORK SURFACE CARRIES BOTH REL TOKENS.
 *
 * `target="_blank"` without `rel="noopener"` hands the opened page a live
 * `window.opener` handle to this one. The destination - or anything it loads -
 * can then navigate the tab the visitor came from, which is reverse tabnabbing:
 * they click through to a destination, come back, and are on a page that is no
 * longer the one they left. `noreferrer` is the other half: without it the
 * full referring URL, including any query string on the inquiry page, is
 * handed to a third party this site does not control.
 *
 * WHY THIS SURFACE SPECIFICALLY. Every other page on this site links inward.
 * The network surfaces exist to send people OUT, to five businesses Solutions
 * Construction does not control, and they are the only place on the site where
 * `target="_blank"` appears at all. One card component today; a footer column,
 * a hub page and a feature block are all rendering the same links.
 *
 * ⛔ BOTH TOKENS, IN THE SAME ELEMENT. Modern browsers imply `noopener` for
 * `target="_blank"`, which is the argument always made for dropping it - and
 * it is not an argument for dropping `noreferrer`, it does not hold for a
 * `rel` that is overwritten with some other token, and "the browser probably
 * handles it" is not a control. The rel is asserted where it is written.
 */

const NETWORK_COMPONENTS = join(process.cwd(), "components", "network");
const NETWORK_PAGES = join(process.cwd(), "app", "(marketing)", "network");
const FOOTER = join(process.cwd(), "components", "marketing", "site-footer.tsx");

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}

/** Comments discuss the rel rule by name; they are not markup. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/**
 * The JSX element containing `index`, from its opening `<` to the `>` that
 * closes the opening tag. Quote and brace tracking, so a `>` inside an
 * attribute string or expression does not end the element early - the same
 * scanner shape the intake-kind sweep uses, and pinned the same way below.
 */
function elementAround(source: string, index: number): string {
  let start = index;
  while (start > 0 && source[start] !== "<") start -= 1;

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
    else if (ch === ">" && depth === 0 && i > start) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

/** `target="_blank"`, however it is spelled or spaced. */
const BLANK = /target\s*=\s*(?:"_blank"|'_blank'|\{\s*["'`]_blank["'`]\s*\})/g;

const paths = [
  ...walk(NETWORK_COMPONENTS),
  ...walk(NETWORK_PAGES),
  ...(existsSync(FOOTER) ? [FOOTER] : []),
];

type NewTabLink = { path: string; element: string };

const newTabLinks: NewTabLink[] = paths.flatMap((p) => {
  const source = code(readFileSync(p, "utf8"));
  return [...source.matchAll(BLANK)].map((m) => ({
    path: p.replace(process.cwd(), "").replace(/\\/g, "/"),
    element: elementAround(source, m.index),
  }));
});

const REL = /rel\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*[`"']([^`"']*)[`"']\s*\})/;

function relTokens(element: string): string[] {
  const m = element.match(REL);
  if (!m) return [];
  return (m[1] ?? m[2] ?? m[3] ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

describe("the new-tab sweep is looking at something", () => {
  it("found files to sweep", () => {
    expect(
      paths.length,
      "no network surface files found - the sweep is blind, not clean",
    ).toBeGreaterThan(0);
  });

  it("found at least one target=\"_blank\"", () => {
    /**
     * ⛔ THE ANCHOR. Every assertion below iterates `newTabLinks`. If the
     * matcher breaks, if the outbound link component is renamed, or if the
     * network components move, the list empties and "every new-tab link is
     * safe" becomes true of nothing - which is precisely the vacuous pass this
     * repository's test doctrine exists to forbid.
     */
    expect(
      newTabLinks.length,
      'no target="_blank" found on any network surface - the matcher is blind',
    ).toBeGreaterThan(0);
  });
});

describe("every target=\"_blank\" carries rel noopener AND noreferrer", () => {
  it("no new-tab link is missing a rel attribute entirely", () => {
    const bare = newTabLinks
      .filter((l) => relTokens(l.element).length === 0)
      .map((l) => `${l.path}: ${l.element.replace(/\s+/g, " ").slice(0, 120)}`);
    expect(bare, 'a target="_blank" ships with no rel at all').toEqual([]);
  });

  it("no new-tab link is missing noopener", () => {
    const missing = newTabLinks
      .filter((l) => !relTokens(l.element).includes("noopener"))
      .map((l) => `${l.path}: ${l.element.replace(/\s+/g, " ").slice(0, 120)}`);
    expect(missing, "reverse tabnabbing: window.opener is live").toEqual([]);
  });

  it("no new-tab link is missing noreferrer", () => {
    const missing = newTabLinks
      .filter((l) => !relTokens(l.element).includes("noreferrer"))
      .map((l) => `${l.path}: ${l.element.replace(/\s+/g, " ").slice(0, 120)}`);
    expect(
      missing,
      "the full referring URL is handed to a third-party destination",
    ).toEqual([]);
  });

  it("the rel and the target are in the SAME element", () => {
    /**
     * The rule that a naive whole-file grep cannot express. A file containing
     * one `target="_blank"` and, fifty lines away, an unrelated
     * `rel="noopener noreferrer"` would satisfy a file-level check while the
     * new-tab link itself carried nothing. Everything above is already scoped
     * to the element; this pins that the scoping is real.
     */
    for (const link of newTabLinks) {
      expect(
        link.element,
        `${link.path}: the swept element does not contain the target it was found by`,
      ).toMatch(BLANK);
      BLANK.lastIndex = 0;
    }
  });
});

describe("the scanner and the matchers actually work", () => {
  it("the element scanner captures a whole multi-line opening tag", () => {
    // VERIFY THE VERIFIER. A scanner that stopped at the first `>` would
    // truncate every real link to `<a` and report the entire set as unsafe.
    const sample = `<a\n  href={entry.externalUrl}\n  target="_blank"\n  rel="noopener noreferrer"\n  className={cn("a > b")}\n>`;
    const element = elementAround(sample, sample.indexOf("target"));
    expect(element, "the scanner truncated before the rel").toContain("rel=");
    expect(relTokens(element)).toEqual(["noopener", "noreferrer"]);
  });

  it("the scanner does not run past the end of the opening tag", () => {
    const sample = `<a href="/x" target="_blank">go</a>\n<a rel="noopener noreferrer" href="/y">other</a>`;
    const element = elementAround(sample, sample.indexOf("target"));
    expect(
      element,
      "a rel from a DIFFERENT element was swept in as if it belonged to this one",
    ).not.toContain("noopener");
  });

  it("an unsafe link is genuinely detected as unsafe", () => {
    // The positive control for the three absence assertions above: if this
    // string passed, none of them could ever fail.
    const unsafe = `<a href="https://example.com" target="_blank">go</a>`;
    const element = elementAround(unsafe, unsafe.indexOf("target"));
    expect(relTokens(element)).toEqual([]);
  });

  it("a rel carrying only one of the two tokens is detected", () => {
    // The branch that DIFFERS, and the likeliest real regression: somebody
    // writes `rel="noopener"` on the grounds that modern browsers imply it.
    const partial = `<a href="https://example.com" target="_blank" rel="noopener">go</a>`;
    const tokens = relTokens(elementAround(partial, partial.indexOf("target")));
    expect(tokens).toContain("noopener");
    expect(tokens).not.toContain("noreferrer");
  });

  it("the target matcher accepts the expression form as well as the literal", () => {
    // `target={"_blank"}` is valid JSX and would otherwise be invisible.
    for (const form of [
      '<a target="_blank" rel="noopener noreferrer" />',
      "<a target='_blank' rel='noopener noreferrer' />",
      '<a target={"_blank"} rel="noopener noreferrer" />',
    ]) {
      BLANK.lastIndex = 0;
      expect(BLANK.test(form), `${form} was not recognised as a new-tab link`).toBe(true);
    }
    BLANK.lastIndex = 0;
    expect(BLANK.test('<a target="_self" />')).toBe(false);
    BLANK.lastIndex = 0;
  });
});
