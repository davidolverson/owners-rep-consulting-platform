import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { about } from "@/lib/about";

/**
 * Nothing guards the claims this hotfix removed.
 *
 * WHY THIS FILE EXISTS
 * The 2026-08-09 hotfix removed an unsupported corporate form, credential
 * claims, a founding year, and a service-area boundary from production. Every
 * one of those could be typed back in tomorrow and all four CI gates would stay
 * green, because no test asserted any of them. That is not hypothetical: the
 * suite was 547/547 green while `"Use of my name or my license on your
 * marketing or your permits."` shipped on /consulting/coaching, and the one
 * licence-shaped guard that existed only matched `license no.` / `license
 * number` / `license #`.
 *
 * THE LESSON THESE PATTERNS ENCODE
 * Match the CLAIM, not one spelling of it.
 *   - "LICENSED & INSURED" was hunted and removed three times while
 *     "LIC. & INSURED - THE STATE" sat in the footer of every page.
 *   - "my license" is a first-person possessive. Denying someone the use of a
 *     thing presupposes you have it, so it asserts a licence just as surely as
 *     a stamp does - and it contains no ampersand, no "insured", and no number.
 *
 * WHAT IS DELIBERATELY NOT MATCHED
 * Statements that the practice does NOT hold a credential, and statements about
 * what OTHER parties carry, are the opposite of this defect. "not a licensed
 * opinion of it", "No course. No certificate.", and a partner disclaimer must
 * all keep passing. The false-positive cases below pin that.
 *
 * This file takes no position on whether a licence is required. That is
 * engagement-specific and belongs to qualified counsel. It only asserts that no
 * unsupported POSITIVE claim ships.
 */

/** Corporate forms. No verified legal-entity evidence has been supplied. */
const CORPORATE_FORM = [
  /\bLLC\b/,
  /\bL\.L\.C\.\b/,
  /\blimited liability company\b/i,
  /\bInc\.\b/,
  /\bIncorporated\b/i,
  /\bCorporation\b/i,
  /\bP\.?L\.?L\.?C\.?\b/,
];

/** Positive credential claims, in every form they have actually appeared. */
const CREDENTIAL = [
  /\bLIC\.?\s*(&|&amp;|and)\s*INSURED\b/i,
  /\bLICEN[SC]ED\s*(&|&amp;|and)\s*INSURED\b/i,
  /\bfully\s+insured\b/i,
  /\bbonded\b/i,
  /\bworkers'?\s*comp\b/i,
  /\bgeneral liability\b/i,
  /**
   * The possessive family. "my license" is the instance that shipped through a
   * green suite, but matching only that word repeats the mistake at a smaller
   * scale: the release branch independently rewrote the same sentence to
   * "Use of my name, MY CREDENTIALS, or my signature on your marketing or your
   * permits", which asserts the same thing and would have walked past a
   * licence-only pattern. On a sentence about permits the two are the same
   * claim, because what goes on a permit IS a licence.
   *
   * Adjacency is required - "my licence", not "their own licences" - so a
   * disclaimer about what OTHER parties carry does not trip it. That case is
   * pinned in the false-positive control below.
   */
  /\b(my|his|our|their)\s+(licen[cs]e|credential|certificat(?:e|ion)|registration|accreditation)s?\b/i,
  /\b(licen[cs]ed|insured)\s+(in|by)\s+the\s+state\b/i,
  /\bmy\s+insurance\b/i,
];

/** A founding date nothing evidences, and a copyright range that implies one. */
const FOUNDING = [
  /\bEST\.?\s*2023\b/i,
  /©\s*\d{4}\s*[-–]\s*\{?year/,
  /\b2023\s*[-–]\s*\{year\}/,
];

/**
 * Regional service boundaries. The approved model is worldwide availability
 * subject to engagement-specific jurisdictional requirements, so a boundary is
 * a claim the business does not make.
 */
const BOUNDARY = [
  /\bservice[-\s]?areas?\b/i,
  /\bareas?\s+(we\s+|i\s+)?serve[ds]?\b/i,
  /\bzones?\s+[ab]\b/i,
  /\bprimary\s+metro\b/i,
  /\bextended\s+(interstate|metro|coverage|area|zone)\b/i,
  /\bcoverage\s+(area|map|zone|radius)\b/i,
  /\bservice\s+radius\b/i,
  /\bwe\s+work\s+across\b/i,
  /\bwithin\s+\d+\s*miles\b/i,
  /**
   * A REGIONAL areaServed, not the property.
   *
   * The first version banned `areaServed:` outright. That is right for this
   * hotfix, which omits the property, and WRONG for the release branch, which
   * deliberately sets `areaServed: "Worldwide"` — the approved Business Intent
   * under REVIEW-NOTE. Once this guard is on `main` and CI runs it against
   * the merge ref, a property ban would have failed the release for asserting
   * the very thing the business approved, and the likely response would have
   * been to weaken the guard.
   *
   * So it matches the claim: a Schema.org jurisdiction node, or a named county
   * used as one. Absence passes. "Worldwide" passes. A county list does not.
   *
   * `"Anytown, West County, South County, North County"` as project history does NOT
   * match, because it names no county AS a county — that string is pinned in
   * the false-positive control below.
   */
  /"@type":\s*"AdministrativeArea"/,
  /\b(?:West County|South County|North County|Outer County|Outer County|Outer County|Outer County)\s+County\b/i,

  /**
   * THE SHAPE, BECAUSE THE TWO PATTERNS ABOVE ARE AN ENUMERATION AND AN
   * ENUMERATION ALWAYS MISSES THE NEXT ONE.
   *
   * Found by mutation on 2026-08-13. All three of these re-add the removed
   * regional boundary and ALL THREE PASSED 67/67 green:
   *
   *   areaServed: ["Anytown", "West County", "South County", "North County"]
   *   areaServed: [{ "@type": "City", name: "Anytown" }, ...]
   *   areaServed: [{ "@type": "City", name: "Westfield" }, ...]
   *
   * The first carries no "County" and no "AdministrativeArea". The others are
   * typed `City` - and `City` is a Schema.org place type the ORIGINAL removed
   * block used on its very first line:
   *
   *   areaServed: [
   *     { "@type": "City", name: "Anytown" },
   *     { "@type": "AdministrativeArea", name: "West County County" },
   *     ... six more
   *   ]
   *
   * So the guard banned one of the two place types the thing it was written
   * against actually used, and a metro boundary written purely in cities -
   * "Anytown, Westfield, Southgate, North Village", the most natural way
   * anyone would re-add it - was invisible to every gate.
   *
   * The rule below is structural instead: AN ENUMERATION OF PLACES IS A
   * BOUNDARY BY CONSTRUCTION. Worldwide availability is one value, never a
   * list, so a list bound to areaServed is the claim regardless of how the
   * places are typed, spelled, or named. `areaServed: "Worldwide"` and a
   * reference to a constant holding it both still pass, and both are pinned in
   * the false-positive control.
   *
   * `serviceArea` is matched with it: same claim, Schema.org's other spelling.
   */
  /\b(?:areaServed|serviceArea)\s*:\s*\[/,
  /\b(?:AREA_SERVED|SERVICE_AREA)\s*=\s*\[/,
  /** A single value that is not the approved worldwide statement. */
  /\b(?:areaServed|serviceArea)\s*:\s*["'`](?!(?:Worldwide|Global)\b)/i,
];

/**
 * Assertions that Acme Advisory manages or superintends construction.
 *
 * the state contractor statute defines a "contractor" to include a person who, for a fee,
 * "accepts, or offers to accept, orders or contracts for performing, MANAGING,
 * OR SUPERINTENDING in whole or in part" the construction or improvement of a
 * building. the state licensing statute then prohibits engaging "OR OFFERING TO
 * ENGAGE" in contracting work without a licence.
 *
 * The statute reaches the OFFER. That is why this guard is about MARKETING
 * COPY and not about what anyone actually did on a jobsite: the words are the
 * exposure. On 2026-08-10 the live service page said "I run the owner's side of
 * the job", headlined "SOMEBODY OWNS THE DATE", sold "schedule ownership", and
 * offered to agree "what I can decide on your behalf".
 *
 * THIS GUARD TAKES NO POSITION ON WHETHER A LICENCE IS REQUIRED. That question
 * is open and is going to the state licensing board (REVIEW-NOTE, U1/U2/U2b).
 * It enforces one thing: the site does not ASSERT the regulated role while the
 * question is open. If the state licensing board answers that the advisory model needs no licence,
 * that still would not make "I run your job" an accurate description of this
 * service - the Business Blueprint promises "documented observations and
 * owner-side recommendations" (REVIEW-NOTE) and states that "Solutions
 * Construction does not control contractor performance" (REVIEW-NOTE).
 *
 * WHAT MUST NOT TRIP THIS GUARD, and why each case is real:
 *  - Disclaimers. "not the contractor, construction manager, or superintendent"
 *    is the opposite of the claim, and the boundary statement added in this
 *    same change says exactly that. A guard that bans its own remedy is worse
 *    than no guard.
 *  - The CLIENT's contractor. "your contractor", "the contractor's schedule",
 *    "hire the builder" describe somebody else's role.
 *  - Legitimate advisory wording: schedule REVIEW, monitoring, observation,
 *    tracking, recommending.
 *  - Removal comments, which quote the old strings on purpose. `code()` strips
 *    them before any assertion, as with every other family in this file.
 */
const REGULATED_ROLE = [
  /\bI run the (job|work|build|project)\b/i,
  /\brun the owner'?s side\b/i,
  /\bowns? the (date|schedule|calendar|job)\b/i,
  /\bschedule ownership\b/i,
  /\bdecide on your behalf\b/i,
  /\bI (manage|superintend|direct) the (construction|job|work|build|trades|means)\b/i,
  /\bI am (the |your )?(construction manager|superintendent)\b/i,
  /\b(we|I) (pull|obtain) (the )?permits\b/i,
];

/** Directories whose output reaches a client, a search engine, or a screen reader. */
const SHIPPED = ["app", "components", "lib"];

function collect(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collect(full, acc);
    else if (/\.(ts|tsx)$/.test(entry)) acc.push(full);
  }
  return acc;
}

/**
 * The removal comments quote the removed claim on purpose, so they must come
 * out before any negative assertion. A guard that trips on its own explanation
 * teaches the next person to delete the explanation.
 */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const files = SHIPPED.flatMap((d) => collect(join(process.cwd(), d))).map((path) => ({
  path: path.replace(process.cwd(), ""),
  source: code(readFileSync(path, "utf8")),
}));

const family = (name: string, patterns: RegExp[]) =>
  describe(name, () => {
    it.each(patterns.map((re) => [re.source, re] as const))("no shipped source states %s", (_label, re) => {
      const offenders = files.filter(({ source }) => re.test(source)).map(({ path }) => path);
      expect(offenders, `${name}: an unsupported claim shipped`).toEqual([]);
    });
  });

describe("no unsupported public claim ships", () => {
  it("found the shipped source to check", () => {
    // Guards the guard. A moved directory would make every assertion below
    // pass by scanning nothing, which is the failure this whole file exists to
    // stop happening somewhere else.
    expect(files.length).toBeGreaterThan(50);
  });

  family("corporate form", CORPORATE_FORM);
  family("credential", CREDENTIAL);
  family("founding year", FOUNDING);
  family("service boundary", BOUNDARY);
  family("regulated role", REGULATED_ROLE);

  it("DOES match every way the removed boundary can be written back", () => {
    /**
     * Verify-the-verifier, and the counterpart to the false-positive control
     * below. Every string here re-adds the regional service boundary the
     * Business Owner removed on 2026-08-09, and every one of them passed this
     * file 67/67 green until 2026-08-13. A guard that has never been shown to
     * fail is not a guard, and this family had two patterns that could only
     * ever catch the exact spelling they were written against.
     */
    const mustTrip = [
      // Bare Text values. Schema.org permits Text, so this is valid markup and
      // carries no "County" and no "AdministrativeArea".
      'areaServed: ["Anytown", "West County", "South County", "North County"],',
      // Typed as City - the type the ORIGINAL block used on its first line.
      'areaServed: [{ "@type": "City", name: "Anytown" }],',
      // A metro written purely in towns, naming no county at all.
      'areaServed: [{ "@type": "City", name: "Westfield" }, { "@type": "City", name: "Southgate" }],',
      // Schema.org's other spelling of the same claim.
      'serviceArea: ["Anytown metro"],',
      // A single non-worldwide value.
      'areaServed: "the surrounding region",',
      // The constant form.
      'const AREA_SERVED = ["Anytown", "West County"];',
    ];
    for (const line of mustTrip) {
      const tripped = BOUNDARY.filter((re) => re.test(line));
      expect(
        tripped.length,
        `a service boundary would ship undetected: "${line}"`,
      ).toBeGreaterThan(0);
    }
  });

  it("does not match a legitimate statement", () => {
    /**
     * False-positive control. These are real strings from this repository and
     * from the pending release branch, and every one of them must keep
     * passing. If a pattern above starts matching one, the pattern is wrong,
     * not the copy.
     *
     * Two kinds are pinned. Credential DENIALS, which are the opposite of the
     * defect: they tell a client what they are NOT getting. And the approved
     * geographic statement, because an earlier version of the boundary rule
     * banned the `areaServed` property outright and would have failed the
     * release branch for asserting the Business Owner's own approved model.
     */
    const allowed = [
      "An appraisal. You get a builder's read on value, not a licensed opinion of it.",
      "Not a course. Not a certificate.",
      "There is no video library and no certificate.",
      // The possessive patterns require adjacency precisely so this passes:
      // what OTHER parties carry is not a claim about this practice.
      "Specialists remain responsible for their own contracts, advice, licenses, and insurance.",
      "Each specialist carries their own insurance and their own licences.",
      "No construction work is bid, contracted, or performed under this brand.",
      // The approved geographic statement. A guard that fails this would block
      // the release for asserting exactly what the Business Owner approved.
      'areaServed: "Worldwide",',
      'const AREA_SERVED = "Worldwide";',
      // Project history: where past work happened, deliberately retained.
      'detail: "Anytown, West County, South County, North County",',
      /**
       * The regulated-role family. Each of these is a real string this change
       * either ADDS or keeps, and every one of them must pass - a guard that
       * fails its own remedy is the defect that gets guards deleted.
       */
      // The boundary statement added by this change. It names the regulated
      // roles precisely in order to disclaim them.
      "I advise; you decide. Acme Advisory is not the contractor, construction manager, or superintendent for your project. Alex does not direct the trades or construction means and methods, contract for the construction work, or pull permits as the contractor.",
      // The CLIENT's contractor and the CLIENT's decisions.
      "You hire the builder. I sit on the owner's side of the job: reviewing the schedule, the draws, the change orders, and the closeout, and telling you what they mean.",
      "Their warranty is theirs. My job is making sure you actually have it in writing.",
      "Signing contracts or spending money in your name. That authority stays with you.",
      "This is owner-side advisory, not superintendence. If you need a super, that is a different hire and I will tell you.",
      // Legitimate advisory wording: review, monitor, observe, track, recommend.
      "schedule review and written recommendations",
      "How many site visits a month, who I talk to, what I review and recommend, and what you decide.",
      "Somebody has to read the calendar and call the slip the week it happens, not the month after.",
    ];
    for (const line of allowed) {
      // Every family, not just the credential ones. The geographic strings
      // above are only protected if BOUNDARY is checked here too.
      const tripped = [...CREDENTIAL, ...CORPORATE_FORM, ...FOUNDING, ...BOUNDARY, ...REGULATED_ROLE].filter((re) =>
        re.test(line),
      );
      expect(tripped.map((re) => re.source), `a legitimate statement tripped a guard: "${line}"`).toEqual([]);
    }
  });
});

describe("what must survive the removals", () => {
  /**
   * The counterpart, and the reason this is not just a banned-word list.
   * Removing a wrong answer must not degrade into no answer.
   */
  /**
   * THE RULE, NOT MY SENTENCE.
   *
   * This asserted the exact words I happened to write: `own count of his
   * operating history` and `not independently audited`. Both were run against
   * the frozen release branches on 2026-08-10 and both FAILED - not because the
   * attribution was missing, but because PR #2/#3 independently wrote a
   * STRONGER one:
   *
   *   main    "...are Alex's own count of his operating history and are not
   *            independently audited."
   *   release "...are Alex's own count of his own operating history. They are
   *            not audited or independently verified."
   *
   * One inserted "own" and one reordered clause, and a guard that is supposed to
   * protect the attribution would have blocked the better version of it. That is
   * the third time on this branch that matching one spelling instead of the
   * claim has produced a wrong answer, and it is the most dangerous of the
   * three: a guard that fails correct code teaches the next person to delete the
   * guard.
   *
   * So the rule is what it always was in prose - the note must say WHOSE count
   * the figures are, and must disclaim independent verification. Any wording
   * that does both passes.
   */
  it("the owner attribution exists and names who counted the figures", () => {
    expect(about.figuresNote, "the attribution does not name Alex").toMatch(/alex/i);
    expect(about.figuresNote, "the attribution does not say whose count it is").toMatch(
      /own count of (?:his|alex's)[^.]*operating history/i,
    );
    expect(about.figuresNote, "the attribution does not disclaim independent verification").toMatch(
      /\bnot\s+(?:independently\s+)?(?:audited|verified)\b/i,
    );
  });

  it("every page that publishes the operating figures also renders the attribution", () => {
    // The decision was applied to two of the three pages on the first pass.
    // /consulting publishes the same figures through lib/consulting.ts and was
    // missed, so the rendering sites are pinned by name rather than trusted.
    const pages = [
      "app/(marketing)/page.tsx",
      "app/(marketing)/about/page.tsx",
      "app/(marketing)/consulting/page.tsx",
    ];
    for (const page of pages) {
      const source = readFileSync(join(process.cwd(), page), "utf8");
      expect(source, `${page} publishes operating figures without the attribution`).toMatch(/figuresNote/);
    }
  });

  it("the response commitment reads as a target, not measured performance", () => {
    const response = about.figures.find((f) => /Response/i.test(f.label));
    expect(response?.value, "a bounded value reads as an observed measurement").not.toMatch(/[≤<]/);
    expect(response?.detail).toMatch(/target/i);
  });

  it("the operating figures themselves are retained", () => {
    const values = about.figures.map((f) => f.value).join(" ");
    expect(values).toMatch(/50\+/);
    expect(values).toMatch(/250K\+/);
  });

  it("Anytown survives as the home base", () => {
    const houses = about.figures.find((f) => /Houses Renovated/i.test(f.label));
    expect(houses?.detail).toMatch(/Anytown/);
  });

  it("the legally-operative pages still name WHO operates them", () => {
    /**
     * The sharpest degradation case in this change. Removing "Solutions
     * Construction LLC" from /terms and /privacy is correct; removing the
     * operator's identity from the two documents whose purpose is to be
     * legally operative would replace a wrong answer with no answer.
     *
     * SCOPED TO THE OPERATIVE SENTENCE ON PURPOSE. The first version of this
     * assertion searched the whole file for "Acme Advisory" and could
     * not fail: both pages carry the trade name in their metadata, so blanking
     * the identity out of the operative text still passed. A guard that cannot
     * fail is the thing this file exists to prevent, so it is matched where the
     * claim actually lives.
     */
    const terms = readFileSync(join(process.cwd(), "app/(marketing)/terms/page.tsx"), "utf8");
    expect(terms, "/terms no longer says who operates the site").toMatch(
      /operated by\s+(?:\{[^}]+\}|Acme Advisory|Alex Builder)/,
    );

    /**
     * A NAME, OR A REFERENCE TO ONE.
     *
     * This read only a string literal: `const ENTITY = "..."`. Run against PR #3
     * on 2026-08-10 it reported "/privacy's ENTITY is not a name" for
     * `const ENTITY = business.tradeName;` - which names the operator perfectly
     * well, through the single source of truth, which is better than the literal
     * this file was written against.
     *
     * The sibling `/terms` assertion above already accepts `{expression}`. This
     * one did not, for no reason other than that main happened to use a literal.
     * Same lesson as the attribution above: a guard that fails correct code is
     * how guards get deleted.
     *
     * A literal must still BE a name, and a reference must still be a reference:
     * `const ENTITY = "";` and a deleted constant both fail, which is the
     * defect this assertion exists to catch.
     */
    const privacy = readFileSync(join(process.cwd(), "app/(marketing)/privacy/page.tsx"), "utf8");
    const rhs = privacy.match(/const ENTITY\s*=\s*([^;]+);/)?.[1]?.trim() ?? "";
    const namesOperator =
      /^["'](?:.*\b(?:Acme Advisory|Alex Builder)\b.*)["']$/.test(rhs) ||
      /^[A-Za-z_$][\w$]*(?:\.[\w$]+)+$/.test(rhs);
    expect(
      namesOperator,
      `/privacy's ENTITY does not name an operator (found: ${rhs || "nothing"})`,
    ).toBe(true);
  });
});

/**
 * Owner-attested figures must carry their attribution on EVERY surface that
 * publishes them, including the ones a reader never scrolls to.
 *
 * The visible stat grids on `/`, `/about` and `/consulting` each render
 * `about.figuresNote`. Metadata did not: `<meta name="description">` is what a
 * search result publishes, and it reaches people who never load the page
 * carrying the attribution line. Three descriptions shipped the figures as
 * unqualified fact.
 *
 * Two of them were named in review. The third - `consultingHub.metaDescription`
 * - was found only by grepping the figure across every shipped file, which is
 * the same defect shape as the licence claim: the named instance gets fixed and
 * its siblings ship. So this guard matches the RULE (a description carrying a
 * figure carries its source) rather than the three strings, and a fourth
 * description added later fails until it is attributed.
 */
const DESCRIPTION_FIELDS = /(?:metaDescription|description):\s*(["`])((?:[^"`\\]|\\.)*)\1/g;
const OWNER_FIGURE = /50\+|\$10M\+|250K\+|250,000/;

describe("owner-attested figures are attributed wherever they publish", () => {
  const descriptions = files.flatMap(({ path, source }) =>
    [...source.matchAll(DESCRIPTION_FIELDS)].map((m) => ({ path, value: m[2] })),
  );

  it("found description fields to check", () => {
    // Positive control: if the matcher breaks, every assertion below passes by
    // checking nothing.
    expect(descriptions.length, "no description fields matched - the matcher is broken").toBeGreaterThanOrEqual(5);
    expect(
      descriptions.some(({ value }) => OWNER_FIGURE.test(value)),
      "no description carries a figure - the figure pattern is broken",
    ).toBe(true);
  });

  it("every description carrying a figure states whose count it is", () => {
    const unattributed = descriptions
      .filter(({ value }) => OWNER_FIGURE.test(value))
      .filter(({ value }) => !/own count/i.test(value))
      .map(({ path }) => path);
    expect(unattributed, "a description publishes an owner-attested figure as unqualified fact").toEqual([]);
  });
});

/**
 * THE BLIND SPOT EVERY OTHER CHECK IN THIS FILE SHARES
 *
 * Everything above reads text. So does `scripts/verify-public-claims.mjs`, which
 * reads delivered HTML, attributes, and JSON-LD. None of them can read a claim
 * that is painted into pixels.
 *
 * That is not a theoretical surface for a construction site. A yard sign, a
 * truck door, a permit placard, or a framed certificate in the background of a
 * project photo carries "LICENSED & INSURED" as publicly as the footer did, and
 * `/img/og.jpg` is the Open Graph and Twitter card for EVERY page in
 * `app/layout.tsx` - so it is the one image that ships with every link anyone
 * ever shares.
 *
 * All twelve images referenced by shipped code were opened and looked at on
 * 2026-08-09. All twelve are clean: no signage, no badge, no credential text.
 * The hashes below are that review. This test's only job is to make sure the
 * review cannot silently go stale - swap an image, add one, or re-encode one,
 * and CI stops until a human has actually looked at the new pixels.
 *
 * DO NOT satisfy a failure here by pasting in the new hash. The hash is not the
 * point; it is a receipt for having looked. Open the file, look at it, then
 * record it.
 *
 * This matters most when real photography replaces the placeholders: a real
 * jobsite photograph is exactly where a licence stamp, an insurance placard, a
 * permit board, a company yard sign, a truck door, or an identifiable address
 * arrives on a site - none of which any text-based check can see.
 */
const REVIEWED_IMAGES: Record<string, string> = {
  /**
   * Every image below is a neutral grey placeholder shipped with the template.
   * When you replace one with real artwork or photography, OPEN IT, confirm it
   * carries no licence, insurance, founding-year, service-area claim, or an
   * identifiable address, and only then record its new hash here.
   */
  "/apple-touch-icon.png":
    "2d7d41bf43cf461a2e956b09e8c3fd172a4ba77d9b87658e0b55b00e097d762f",
  "/icon-192.png":
    "afddf90496d58b3418fb77465403fc2c00eaa84ce07fa3058494fc7db2b3ce7a",
  "/icon-512.png":
    "6f1155a46901d4467810833e6784035bc667bb633f8cba5015c2f2d7be0d762e",
  "/img/areas/lakeside.jpg":
    "961d3b7b1c9aae13c8a1e3b6118c15ddff4ba5cc956d6b993f3827bf5013bb04",
  "/img/areas/lakeside.webp":
    "84934bd9109bdfc6b44d9836764da4b26bfd118867f96dd9195c1d84065d07b8",
  "/img/areas/midtown.jpg":
    "961d3b7b1c9aae13c8a1e3b6118c15ddff4ba5cc956d6b993f3827bf5013bb04",
  "/img/areas/midtown.webp":
    "84934bd9109bdfc6b44d9836764da4b26bfd118867f96dd9195c1d84065d07b8",
  "/img/areas/north-county.jpg":
    "961d3b7b1c9aae13c8a1e3b6118c15ddff4ba5cc956d6b993f3827bf5013bb04",
  "/img/areas/north-county.webp":
    "84934bd9109bdfc6b44d9836764da4b26bfd118867f96dd9195c1d84065d07b8",
  "/img/areas/northside.jpg":
    "961d3b7b1c9aae13c8a1e3b6118c15ddff4ba5cc956d6b993f3827bf5013bb04",
  "/img/areas/northside.webp":
    "84934bd9109bdfc6b44d9836764da4b26bfd118867f96dd9195c1d84065d07b8",
  "/img/areas/old-town.jpg":
    "961d3b7b1c9aae13c8a1e3b6118c15ddff4ba5cc956d6b993f3827bf5013bb04",
  "/img/areas/old-town.webp":
    "84934bd9109bdfc6b44d9836764da4b26bfd118867f96dd9195c1d84065d07b8",
  "/img/areas/south-county.jpg":
    "961d3b7b1c9aae13c8a1e3b6118c15ddff4ba5cc956d6b993f3827bf5013bb04",
  "/img/areas/south-county.webp":
    "84934bd9109bdfc6b44d9836764da4b26bfd118867f96dd9195c1d84065d07b8",
  "/img/brand/brand-lockup-footer.png":
    "bee0a44fa530ec0c91b26482a4d4d0d864683a01a11e5187cf769efd705faa61",
  "/img/brand/brand-lockup-footer.webp":
    "4b428f3aeaf8d051c28a6d9b51a28b896cfc9d61b1fe4fc5e329102c32d975d3",
  "/img/brand/brand-master.png":
    "c22b49be40de97179a37a7c491765f87abfddf0c7fb4bec256f6276ddc9d432c",
  "/img/brand/brand-nav.png":
    "91cd5775b11b833c292bb96cff51575d5f1c02e583329ce6115ed7a26c8ad5d8",
  "/img/hero/coastal-sunset.webp":
    "1bd002a4e0b16e361dac17a4f2178892f5104c1e080af0d8a1526c5e599eeec0",
  "/img/og.jpg":
    "e56accfe9a2f25a25856e1523f0dd16a250cd808df97a47ca3e0ae5f9d42ad6b",
  "/img/og.webp":
    "7946c68b6bf8083cc994fd615f02c9eb355d5d2fa18e06cd0ef5cd42bc770511",
  "/img/projects/midtown-bath-after.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/midtown-bath-after.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/midtown-bath-before.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/midtown-bath-before.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/northside-addition-after.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/northside-addition-after.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/northside-addition-before.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/northside-addition-before.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/northside-kitchen-after.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/northside-kitchen-after.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/northside-kitchen-before.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/northside-kitchen-before.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/oldtown-exterior-after.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/oldtown-exterior-after.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/oldtown-exterior-before.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/oldtown-exterior-before.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/westcounty-livingroom-after.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/westcounty-livingroom-after.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/westcounty-livingroom-before.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/westcounty-livingroom-before.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/westcounty-ranch-after.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/westcounty-ranch-after.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/projects/westcounty-ranch-before.jpg":
    "67d5e63b5f71e1d6a155426980e771b9606f9208bdd1801760f37868ff23d9f6",
  "/img/projects/westcounty-ranch-before.webp":
    "13ea57fb842d999dd8d7939049c085c4983a2d4e0d320e73501495c92cedcb9d",
  "/img/textures/black-gold-marble.webp":
    "60cc50fbace602b1107712609df3ffa39ee6a94d99f10ca064984671fdb8c78b",
};

/**
 * Image paths referenced by shipped code, read from the comment-stripped source
 * so a path quoted inside a removal note does not count as shipped. Icons are
 * matched too: they are declared in `app/manifest.ts`, and a logo mark is
 * exactly the kind of artwork that acquires an "EST. 2023" lockup one day.
 */
const referencedImages = [
  ...new Set(
    files.flatMap(({ source }) => [
      ...(source.match(/\/img\/[A-Za-z0-9/_-]+\.(?:jpe?g|png|webp|avif|gif|svg)/g) ?? []),
      ...(source.match(/\/(?:icon-\d+|apple-touch-icon)\.png/g) ?? []),
    ]),
  ),
].sort();

describe("no unsupported claim ships in an image", () => {
  it("found the images to check", () => {
    // The positive control. An earlier sweep in this project reported
    // "0/0 pages attributed" as a PASS when every fetch had silently failed,
    // so an empty result set is never allowed to read as clean.
    expect(referencedImages.length, "no image references found - the matcher is broken").toBeGreaterThanOrEqual(8);
    expect(Object.keys(REVIEWED_IMAGES).length, "the review ledger is empty").toBeGreaterThanOrEqual(8);
  });

  it.each(referencedImages.map((p) => [p] as const))("%s has been looked at by a human", (path) => {
    const expected = REVIEWED_IMAGES[path];
    expect(
      expected,
      `${path} ships but nobody has recorded looking at it. Open the file, confirm it carries no licence, insurance, founding-year, or service-area claim in the artwork, then add its hash to REVIEWED_IMAGES.`,
    ).toBeDefined();

    const file = join(process.cwd(), "public", path);
    expect(existsSync(file), `${path} is referenced by shipped code but missing from public/`).toBe(true);

    const actual = createHash("sha256").update(readFileSync(file)).digest("hex");
    expect(
      actual,
      `${path} changed since it was reviewed. Look at the new pixels before updating this hash.`,
    ).toBe(expected);
  });
});
