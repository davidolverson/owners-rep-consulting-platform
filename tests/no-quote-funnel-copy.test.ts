import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * COPY-001. This practice bills by the hour and never quotes.
 *
 * `tests/consulting.test.ts` already bans marketing phrases, but it reads the
 * `lib/` content modules only. The quote language that actually survived the
 * spinoff was hardcoded in JSX - including on `/privacy`, a legal surface,
 * where it told visitors "we use what you send to respond to your quote
 * request" for a service that produces no quote. It also sat in the operator
 * guide, where it teaches Alex the wrong model of his own business.
 *
 * So this scans the shipped pages and components, which is where it hid.
 *
 * ⛔ It bans the FUNNEL PHRASING, not the word. "Real quotes from clients" on
 * the testimonials screen is a quotation and is correct; `csv.ts` doubling
 * embedded quotes is a different word entirely. Banning "quote" outright would
 * fail on all of those and get switched off.
 */

/**
 * `lib` added 2026-08-12. This swept only the JSX roots because that is where
 * the quote copy it was written for had hidden - but the content modules and
 * the three notify/email modules live in `lib`, and an email is the one client
 * surface that cannot be corrected after it is sent.
 */
const ROOTS = ["app", "components", "lib"];

/** Phrasings that describe THIS business as issuing quotes. */
const BANNED = [
  "quote request",
  "quote form",
  "request a quote",
  "requests a quote",
  "get a quote",
  "quoted price",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(full)) out.push(full);
  }
  return out;
}

describe("no quote-funnel copy on a practice that bills hourly", () => {
  const files = ROOTS.flatMap((r) => walk(join(process.cwd(), r)));

  it("scans a believable number of files", () => {
    // Guards the guard: a broken walk() returning [] would make every
    // assertion below pass by finding nothing.
    expect(files.length).toBeGreaterThan(40);
  });

  it("finds the banned phrasing nowhere in the shipped pages", () => {
    const hits: string[] = [];

    for (const file of files) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, i) => {
        const lower = line.toLowerCase();

        /**
         * The closed remodel funnel may still be DESCRIBED as history - the
         * admin guide explains that Leads holds "older remodel-quote requests
         * from before the site split". That sentence is true and useful. What
         * is banned is the present-tense claim, so a line that names remodel is
         * talking about the old business and is left alone.
         */
        if (lower.includes("remodel")) return;

        for (const phrase of BANNED) {
          if (lower.includes(phrase)) {
            hits.push(
              `${file.replace(process.cwd(), "").replace(/\\/g, "/")}:${i + 1}  "${phrase}"  ${line.trim().slice(0, 90)}`,
            );
          }
        }
      });
    }

    expect(hits, `quote-funnel copy found:\n${hits.join("\n")}`).toEqual([]);
  });

  it("would catch the phrasing if it came back", () => {
    // Mutation check in place: prove the matcher fires on the exact sentence
    // that shipped on /privacy, so an empty result above means "clean" rather
    // than "matcher broken".
    const regression =
      "We use what you send to respond to your quote request — that's it.";
    expect(
      BANNED.some((p) => regression.toLowerCase().includes(p)),
    ).toBe(true);
  });
});
