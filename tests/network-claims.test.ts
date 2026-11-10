import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { NETWORK_HOSTS } from "@/lib/network";

/**
 * WHAT THE NETWORK SURFACES MAY SAY ABOUT SOMEBODY ELSE'S BUSINESS.
 *
 * The five destinations are separate businesses, platforms, brokerages and
 * developments. Acme Advisory does not own them, does not develop
 * them, does not sell their inventory and does not represent them. The
 * approved disclosure says exactly that.
 *
 * The exposure is that this is the FIRST surface on the site where writing the
 * natural marketing sentence produces a false statement. "Our portfolio",
 * "our development", "we own" and "exclusively represent" are how anyone
 * describes a partner page without thinking about it, and each one converts a
 * link into a claim of ownership, agency or brokerage. "Guaranteed returns"
 * on a page carrying a foreign real-estate price is a securities-flavoured
 * promise the business does not make. "Licensed and insured" is the claim this
 * repository has already had to remove from production three times.
 *
 * THE PATTERNS MATCH THE CLAIM, NOT ONE SPELLING OF IT. That is the lesson
 * tests/public-claims.test.ts encodes in prose and paid for twice: "LICENSED &
 * INSURED" was hunted and removed three times while "LIC. & INSURED" sat in
 * the footer of every page. Plurals, possessives, "and"/"&", and flexible
 * whitespace are all folded in, and both a positive and a false-positive
 * control pin the patterns so they can neither go blind nor start failing
 * honest copy.
 *
 * ⛔ NEGATIONS MUST KEEP PASSING. "We do not own or develop these" and the
 * approved disclosure are the REMEDY for this defect. A guard that bans its
 * own remedy is worse than no guard, so the adjacency in each pattern is
 * deliberate and the false-positive control below pins it.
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

/**
 * Comments quote the removed claims on purpose - the footer carries a note
 * naming the exact "LIC. & INSURED - THE STATE" line that was taken
 * out - so they come out before any negative assertion.
 */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const paths = [
  ...walk(NETWORK_COMPONENTS),
  ...walk(NETWORK_PAGES),
  ...(existsSync(FOOTER) ? [FOOTER] : []),
];

const files = paths.map((p) => ({
  path: p.replace(process.cwd(), "").replace(/\\/g, "/"),
  raw: readFileSync(p, "utf8"),
  source: code(readFileSync(p, "utf8")),
}));

/**
 * OWNERSHIP, AGENCY AND PERFORMANCE CLAIMS.
 *
 * Each is written to catch the claim in the forms it would actually be typed,
 * and to require adjacency so a denial of the same thing survives.
 */
const FORBIDDEN: [string, RegExp][] = [
  ["our development(s)", /\bour\s+developments?\b/i],
  ["our portfolio", /\bour\s+portfolios?\b/i],
  ["our project(s) / properties / listings", /\bour\s+(?:properties|listings|residences)\b/i],
  ["we own", /\bwe\s+own\b/i],
  ["we develop", /\bwe\s+develop(?:ed|s)?\b/i],
  ["we sell", /\bwe\s+sell\b/i],
  ["our brokerage", /\bour\s+brokerages?\b/i],
  ["our companies", /\bour\s+(?:companies|company)\b/i],
  ["exclusively represent", /\bexclusiv(?:e|ely)\s+(?:represent|representation|listing|agent)/i],
  ["guaranteed return(s)", /\bguarantee[ds]?\s+returns?\b/i],
  ["licensed and insured", /\blicen[sc]ed\s*(?:&|&amp;|and|,)?\s*(?:and\s+)?insured\b/i],
  ["lic. & insured", /\blic\.?\s*(?:&|&amp;|and)\s*insured\b/i],
];

describe("the network claim sweep is looking at something", () => {
  /**
   * ⛔ THE ANCHOR. Every assertion below is `not.toMatch` over `files`. An
   * empty set satisfies all of them, and "no forbidden phrasing found" would
   * read as clean when the truth was that the directories moved. An earlier
   * sweep in this project reported "0/0 pages attributed" as a PASS when every
   * fetch had silently failed; that is the failure being closed here.
   */
  it("found network surfaces to check", () => {
    expect(
      files.length,
      "no network surface files found - the sweep is blind, not clean",
    ).toBeGreaterThan(0);
  });

  it("the footer is in the set, because it carries the destination links", () => {
    expect(existsSync(FOOTER), "components/marketing/site-footer.tsx is missing").toBe(true);
    expect(files.map((f) => f.path)).toContain(
      "/components/marketing/site-footer.tsx",
    );
  });

  it("reports which network directories exist, so an empty one is visible", () => {
    /**
     * Not a hard failure: nine agents are landing these files in parallel and
     * a directory that has not arrived yet is a schedule fact, not a defect.
     * But it must be LOUD rather than silent - the assertion message names
     * what was found so a reader can never mistake an unwritten surface for a
     * swept one.
     */
    const present = {
      "components/network": walk(NETWORK_COMPONENTS).length,
      "app/(marketing)/network": walk(NETWORK_PAGES).length,
    };
    expect(
      Object.values(present).reduce((a, b) => a + b, 0),
      `no network component or page files exist yet: ${JSON.stringify(present)}`,
    ).toBeGreaterThan(0);
  });
});

describe("no network surface claims ownership, agency, or a guaranteed outcome", () => {
  it.each(FORBIDDEN.map(([label, re]) => [label, re] as const))(
    "no surface says %s",
    (label, re) => {
      const offenders = files
        .filter(({ source }) => re.test(source))
        .map(({ path }) => path);
      expect(
        offenders,
        `a network surface claims "${label}" about a destination it does not own`,
      ).toEqual([]);
    },
  );

  it("DOES catch every way the claim would actually be typed", () => {
    /**
     * VERIFY THE VERIFIER. The block above is entirely negative, so a broken
     * pattern set passes it forever. Every string here is a plausible sentence
     * for a partner page and every one must trip at least one pattern.
     */
    const mustTrip = [
      "Explore our developments across the state and International.",
      "One of our development partners.",
      "Browse our portfolio of connected destinations.",
      "We own and operate five connected businesses.",
      "We develop, we sell, and we stand behind every unit.",
      "Talk to our brokerage about availability.",
      "Our companies span construction, land, and real estate.",
      "Acme Advisory exclusively represents this development.",
      "Exclusive listing agent for the coastal residences.",
      "Guaranteed returns of 8% on every unit.",
      "A guaranteed return on your investment.",
      "Licensed and insured across the state.",
      "LIC. & INSURED - THE STATE",
      "LICENSED &amp; INSURED",
      "Our properties are selling fast.",
    ];
    for (const line of mustTrip) {
      const tripped = FORBIDDEN.filter(([, re]) => re.test(line));
      expect(
        tripped.length,
        `an ownership claim would ship undetected: "${line}"`,
      ).toBeGreaterThan(0);
    }
  });

  it("does not trip on the disclosure or on any denial of the same claim", () => {
    /**
     * FALSE-POSITIVE CONTROL, and the more important half. Every string here
     * is either the approved disclosure, a denial, or an accurate description
     * of what a connected destination is. A pattern that matches one of these
     * would fail the correct copy and get itself deleted.
     */
    const allowed = [
      // The approved disclosure, verbatim from lib/network.ts.
      "Linked destinations are separate businesses, platforms, brokerages, developments, or third-party websites. Their own terms, privacy practices, licenses, pricing, inventory, contracts, and controlling documents apply. A link or introduction does not guarantee availability, performance, financing, appreciation, returns, or acceptance.",
      // Denials. These are the remedy.
      "Acme Advisory does not own, develop, or sell any of these.",
      "We do not own this development and we do not represent its sellers.",
      "Nothing here is a guarantee of returns.",
      "No return is guaranteed and none is implied.",
      "Each destination carries its own licenses and its own insurance.",
      "They are not licensed by, insured by, or affiliated with Acme Advisory.",
      // Accurate descriptions of the relationship.
      "A development Alex has worked with. Their sales team owns the pricing.",
      "The developer's own contract, licences, and inventory apply.",
      "Alex can make an introduction. He cannot promise one will be accepted.",
      "Ask Alex about this destination.",
    ];
    for (const line of allowed) {
      const tripped = FORBIDDEN.filter(([, re]) => re.test(line)).map(([l]) => l);
      expect(
        tripped,
        `honest copy tripped a network claims guard: "${line}"`,
      ).toEqual([]);
    }
  });
});

describe("plain hyphens on every network surface", () => {
  /**
   * The four sibling sites are read side by side by Alex and an em dash on
   * one of them is the only difference between them. The rule already exists
   * on partner-community as a failing test; it applies here because the network
   * disclosure is shared wording.
   *
   * Checked against the RAW file, comments included: a comment is source
   * somebody copies out of, and a stray em dash in one propagates.
   */
  it("no network surface contains an em dash", () => {
    const offenders = files
      .filter(({ raw }) => raw.includes("—"))
      .map(({ path }) => path);
    expect(offenders, "an em dash shipped on a network surface").toEqual([]);
  });

  it("the em dash detector is not looking for a hyphen", () => {
    // Verify the verifier: a detector aimed at "-" would flag every file and a
    // detector aimed at nothing would flag none.
    expect("a — b".includes("—")).toBe(true);
    expect("a - b".includes("—")).toBe(false);
  });
});

describe("every literal destination URL on a network surface is a locked host", () => {
  /**
   * A hard-coded outbound link bypasses the CMS entirely, which means it also
   * bypasses `checkDestinationUrl` - the one place the five hosts are
   * enforced. The footer holds five of them today. This is the guard that
   * stops a sixth destination, or a redirect wrapper, arriving as a string
   * literal that no validator ever sees.
   */
  const URL_LITERAL = /https?:\/\/[A-Za-z0-9._~:/?#@!$&'()*+,;=%-]+/g;
  const allowedHosts = new Set(
    Object.values(NETWORK_HOSTS).flatMap((h) => [h, `www.${h}`]),
  );

  /**
   * A JSON-LD `@context` IS A VOCABULARY NAME, NOT A LINK.
   *
   * `"@context": "https://schema.org"` is an identifier for a namespace. No
   * browser navigates to it, no visitor can click it, and it is not a
   * destination this site publishes - so requiring it to be one of the five
   * hosts would fail correct code, which is how guards get deleted.
   *
   * The exemption is SCOPED TO THE POSITION, not to the host. A schema.org URL
   * used as an `href` is still swept, because that would be a real outbound
   * link. Both halves are pinned in the control at the bottom of this block.
   */
  const CONTEXT_POSITION = /["']@(?:context|vocab)["']\s*:\s*["']$/;

  const isVocabulary = (source: string, index: number): boolean =>
    CONTEXT_POSITION.test(source.slice(Math.max(0, index - 40), index));

  const found = files.flatMap(({ path, source }) =>
    [...source.matchAll(URL_LITERAL)]
      .filter((m) => !isVocabulary(source, m.index))
      .map((m) => ({ path, url: m[0] })),
  );

  it("found URL literals to check", () => {
    // Anchor: the footer's five destination links. Zero URLs would make both
    // assertions below pass while the links were gone or moved out of reach.
    expect(
      found.length,
      "no URL literal found on any network surface - the extractor is blind",
    ).toBeGreaterThanOrEqual(5);
  });

  it("every one of them is https", () => {
    const insecure = found.filter((f) => !f.url.startsWith("https://"));
    expect(
      insecure.map((f) => `${f.path}: ${f.url}`),
      "a network surface links out over http",
    ).toEqual([]);
  });

  it("every one of them points at a locked destination host", () => {
    const wrong = found.filter((f) => {
      try {
        return !allowedHosts.has(new URL(f.url).hostname.toLowerCase());
      } catch {
        return true;
      }
    });
    expect(
      wrong.map((f) => `${f.path}: ${f.url}`),
      "a network surface links to a host that is not one of the five",
    ).toEqual([]);
  });

  it("the sweep finds real outbound links, so the host check is not vacuous", () => {
    /**
     * THE ANCHOR, REWRITTEN 2026-08-20. KEEP THE INTENT, DROP THE ASSUMPTION.
     *
     * This used to assert that every locked destination was linked somewhere.
     * That was true only while all five were published, and it stopped being
     * true the moment publication became a CMS decision: on 2026-08-20 three
     * destinations were unpublished, and the correct behaviour is that they
     * have NO link on any surface. The old assertion would have failed the
     * build for doing exactly the right thing - and the cheapest way to make a
     * guard like that green is to delete it.
     *
     * ⛔ So this must NOT check which destinations are linked. Which ones are
     * linked is the owner's call, made in /admin/network, and a test cannot
     * read production's publication state.
     *
     * The intent it does keep is the original one: "a guard that only rejects
     * extra hosts is satisfied by a page with no links on it at all". So it
     * proves the sweep found real links, and that every host it found is a
     * locked one. Both halves survive; only the publication claim is gone.
     */
    const linked = new Set(
      found.flatMap((f) => {
        try {
          return [new URL(f.url).hostname.toLowerCase().replace(/^www\./, "")];
        } catch {
          return [];
        }
      }),
    );

    expect(
      found.length,
      "the sweep found no outbound destination link at all - the host check above is passing vacuously",
    ).toBeGreaterThan(0);

    expect(
      linked.size,
      "the sweep found links but resolved no host from them - the extractor is broken",
    ).toBeGreaterThan(0);

    // Every host it did find must be one of the locked ones. Same property the
    // test above asserts per-link, restated over the deduplicated set so a
    // single stray host cannot hide among many correct links.
    const stray = [...linked].filter(
      (host) => !Object.values(NETWORK_HOSTS).includes(host),
    );
    expect(
      stray,
      "a network surface links to a host outside the locked list",
    ).toEqual([]);
  });

  it("the URL extractor and the host check both work", () => {
    /**
     * VERIFY THE VERIFIER for both halves: the extractor must find a URL in
     * ordinary JSX, and the host check must reject the lookalike shapes
     * checkDestinationUrl exists to reject.
     */
    const sample = 'href="https://resort.example.com/residences"';
    const extracted = [...sample.matchAll(URL_LITERAL)].map((m) => m[0]);
    expect(extracted, "the extractor missed an ordinary href").toHaveLength(1);

    expect(allowedHosts.has("resort.example.com")).toBe(true);
    expect(allowedHosts.has("resort.example.com.evil.tld")).toBe(false);
    expect(allowedHosts.has("booking.resort.example.com")).toBe(false);
  });

  it("the vocabulary exemption is positional, not a host allowlist", () => {
    /**
     * Both directions. A JSON-LD context must be exempt, and the SAME host
     * used as a link must not be - otherwise the exemption would become a
     * permanent hole that any outbound link could be routed through.
     */
    const context = '"@context": "https://schema.org",';
    const contextIdx = context.indexOf("https://");
    expect(
      isVocabulary(context, contextIdx),
      "a JSON-LD @context is being swept as if it were a destination link",
    ).toBe(true);

    const link = 'href="https://schema.org/Residence"';
    const linkIdx = link.indexOf("https://");
    expect(
      isVocabulary(link, linkIdx),
      "an href was exempted just because of its host",
    ).toBe(false);
  });
});
