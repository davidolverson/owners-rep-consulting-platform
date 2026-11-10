import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildConsultingHub,
  buildConsultingInquiry,
  buildConsultingServices,
  CONSULTING_INTAKE_HREF,
  consultingPartners,
  consultingPrinciples,
  consultingSlugs,
  getConsultingService as lookupService,
  PARTNER_INTAKE_HREF,
} from "@/lib/consulting";
import {
  BILLING_INCREMENT_HUNDREDTHS,
  buildRatesFaq,
  buildRatesPage,
  buildRateSheet,
  buildSampleInvoice,
  consultingTerms,
  markupSentence,
  minimumSentence,
  NET_TERMS_DAYS,
  SAMPLE_EXPENSE_LABEL,
  travelSentence,
  type ConsultingTerms,
} from "@/lib/consulting-terms";
import { EXPENSE_GROUP_LABEL } from "@/lib/invoicing/math";
import { formatCents, multiplyHoursByRate } from "@/lib/invoicing/money";
import {
  DEFAULT_HOURLY_RATE_CENTS,
  DEFAULT_TERMS_NET_DAYS,
} from "@/lib/invoicing/settings";
import { buildPublishedRate } from "@/lib/rate";

/**
 * The copy is a pure function of a PublishedRate, so these tests build it once
 * at the coded baseline and assert on the result.
 *
 * The SEAM between this and the database - that the rate really is the row
 * Alex writes from /admin/settings - is tests/published-rate.test.ts. Between
 * them the whole path is covered: row -> reading -> copy -> page.
 */
const RATE = buildPublishedRate(DEFAULT_HOURLY_RATE_CENTS);
const RATE_CENTS = RATE.cents;
const RATE_DISPLAY = RATE.display;
const RATE_SCHEMA_PRICE = RATE.schemaPrice;

const consultingHub = buildConsultingHub(RATE);
const consultingServices = buildConsultingServices(RATE);
const consultingInquiry = buildConsultingInquiry(RATE);
const ratesPage = buildRatesPage(RATE);
const rateSheet = buildRateSheet(RATE);
const { lines: sampleLines, totalLabel: sampleTotalLabel } =
  buildSampleInvoice(RATE);

/** Slug lookup at the baseline rate, so existing call sites read unchanged. */
function getConsultingService(slug: string) {
  return lookupService(slug, RATE);
}

/**
 * Walk every string in a content module so the copy rules below are enforced on
 * the whole section rather than on whichever field somebody remembered.
 */
function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectStrings(v, out);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectStrings(v, out);
  }
  return out;
}

const allCopy = collectStrings([
  consultingHub,
  consultingServices,
  consultingPrinciples,
  consultingPartners,
  consultingInquiry,
  ratesPage,
  rateSheet,
  sampleLines,
  buildRatesFaq(consultingTerms),
]);

describe("consulting catalog", () => {
  it("keeps consultingSlugs in step with consultingServices", () => {
    expect(consultingSlugs).toEqual(consultingServices.map((s) => s.slug));
  });

  it("has no duplicate slugs", () => {
    expect(new Set(consultingSlugs).size).toBe(consultingSlugs.length);
  });

  it("resolves every published slug and rejects anything else", () => {
    for (const slug of consultingSlugs) {
      expect(getConsultingService(slug)?.slug).toBe(slug);
    }
    expect(getConsultingService("owners-rep")).toBeUndefined();
    expect(getConsultingService("")).toBeUndefined();
    expect(getConsultingService("CONSULTATION")).toBeUndefined();
  });

  it("gives every sheet the content each page section renders", () => {
    for (const s of consultingServices) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.metaTitle.length).toBeGreaterThan(0);
      // Google truncates past ~160; a longer one is a copy bug, not a warning.
      expect(s.metaDescription.length).toBeLessThanOrEqual(200);
      expect(s.lede.length).toBeGreaterThan(20);
      expect(s.problem.body.length).toBeGreaterThan(20);
      expect(s.delivers.length).toBeGreaterThanOrEqual(4);
      expect(s.engagement.length).toBeGreaterThanOrEqual(3);
      expect(s.notIncluded.length).toBeGreaterThanOrEqual(3);
      expect(s.faq.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps FAQ questions unique inside each sheet", () => {
    for (const s of consultingServices) {
      const questions = s.faq.map((f) => f.question);
      expect(new Set(questions).size).toBe(questions.length);
    }
    const rateQuestions = buildRatesFaq(consultingTerms).map((f) => f.question);
    expect(new Set(rateQuestions).size).toBe(rateQuestions.length);
  });

  it("points every og:image at a file that actually ships", () => {
    const images = [
      consultingHub.ogImage,
      consultingPrinciples.ogImage,
      consultingPartners.ogImage,
      consultingInquiry.ogImage,
      ratesPage.ogImage,
      ...consultingServices.map((s) => s.ogImage),
    ];
    for (const src of images) {
      expect(src.startsWith("/img/")).toBe(true);
      expect(existsSync(join(process.cwd(), "public", src))).toBe(true);
    }
  });

  it("tags both intake links so a consulting lead is identifiable today", () => {
    expect(CONSULTING_INTAKE_HREF).toContain("/consulting/inquiry");
    expect(CONSULTING_INTAKE_HREF).toContain("ref=consulting");
    expect(PARTNER_INTAKE_HREF).toContain("ref=partner");
  });

  it("has eight operating rules, numbered in order", () => {
    expect(consultingPrinciples.rules).toHaveLength(8);
    expect(consultingPrinciples.rules.map((r) => r.n)).toEqual([
      "01",
      "02",
      "03",
      "04",
      "05",
      "06",
      "07",
      "08",
    ]);
  });
});

describe("no rate is typed into the copy modules", () => {
  /**
   * The guard behind honesty rule 4 in lib/consulting.ts.
   *
   * Every price in these two files now arrives as a PublishedRate field. A
   * hand-typed one would render correctly today and become a lie the first time
   * Alex changes the rate from /admin/settings - which is exactly the shape
   * of DEGRADED-002, and it left no failing test behind when it happened,
   * because a constant that happens to be right is indistinguishable from a
   * wired value until the day it moves.
   *
   * Comments are stripped first: both files explain WHY the literal was
   * removed, and a guard that trips on its own explanation teaches the next
   * person to delete the explanation.
   */
  const COPY_MODULES = ["lib/consulting.ts", "lib/consulting-terms.ts"];

  /**
   * A dollar amount that could be a PRICE: $350, $350.00, $1,200.
   *
   * ⛔ The trailing `(?![\d.,]|\s*[KMB]\b)` is not noise. lib/consulting.ts
   * legitimately carries "$10M+" - Alex's career property volume, a
   * credential from lib/about.ts, not a price of anything sold. A sweep that
   * flagged it would have been switched off or narrowed to nothing, and this
   * guard is only worth having if it can stay on.
   */
  const PRICE_LITERAL = /\$\d[\d,]*(\.\d{2})?(?![\d.,]|\s*[KMB]\b)/g;

  function codeOf(file: string): string {
    return readFileSync(join(process.cwd(), file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
  }

  it.each(COPY_MODULES)("%s contains no price literal", (file) => {
    expect(codeOf(file).match(PRICE_LITERAL) ?? []).toEqual([]);
  });

  it("the detector actually finds a price literal", () => {
    // Verify-the-verifier: a regex that matches nothing passes the two
    // assertions above no matter what the files contain.
    expect("Alex bills $350.00 an hour".match(PRICE_LITERAL)).toEqual([
      "$350.00",
    ]);
    expect("a $1,200 permit fee".match(PRICE_LITERAL)).toEqual(["$1,200"]);
    expect("$350 / HR".match(PRICE_LITERAL)).toEqual(["$350"]);
  });

  it("the detector ignores the career figures, which are not prices", () => {
    // The other half of the calibration. If this stopped being true the sweep
    // would fail on honest copy, and the fix would be to weaken the sweep.
    expect("$10M+ property handled".match(PRICE_LITERAL)).toBeNull();
    expect("$100K-$500K+ projects".match(PRICE_LITERAL)).toBeNull();
  });

  it("the rendered copy still states a price, so the sweep is not passing on silence", () => {
    // The cheapest way to satisfy the sweep above would be to stop quoting the
    // rate at all. This is the control that says the price is still published,
    // it just comes from the parameter now.
    expect(allCopy.some((s) => PRICE_LITERAL.test(s))).toBe(true);
  });
});

describe("consulting copy rules", () => {
  // DESIGN.md bans these outright. Zero tolerance is the stated standard.
  const banned = [
    "Built for the state",
    "Trusted by",
    "Get Started",
    "Get a quote",
    "platform",
    "solution",
  ];

  it("uses none of the banned phrases", () => {
    /**
     * DESIGN.md bans the MARKETING word "solution". It does not ban the
     * business's own legal name, which contains it.
     *
     * This surfaced on 2026-08-10 when the advisory scope boundary was added to
     * the service page: "Acme Advisory is not the contractor,
     * construction manager, or superintendent for your project" tripped the
     * "solution" rule on the proper noun. The copy was right and the check was
     * matching a substring instead of the claim - the same defect shape as the
     * licence sweep that searched for one spelling, and the attribution guard
     * that demanded one wording.
     *
     * The brand name is removed before matching, so "our solution" still fails
     * and the company's own name does not.
     */
    const withoutBrandName = allCopy.map((s) =>
      s.replace(/Acme Advisory/g, "the practice"),
    );
    for (const phrase of banned) {
      const hit = withoutBrandName.find((s) =>
        s.toLowerCase().includes(phrase.toLowerCase()),
      );
      expect(hit, `banned phrase "${phrase}" in: ${hit}`).toBeUndefined();
    }
  });

  it("uses plain hyphens, never em or en dashes", () => {
    const hit = allCopy.find((s) => /[–—]/.test(s));
    expect(hit, `dash in: ${hit}`).toBeUndefined();
  });

  /**
   * The reference invoice this practice was modelled on billed $275/hr with a
   * 12% expense markup. Those belong to another firm. If either ever lands in
   * this copy it is a fabricated commercial term with Alex's name under it.
   */
  it("never quotes the reference firm's rate or markup", () => {
    const hit = allCopy.find((s) =>
      /\$?275(\.00)?\s*(\/|per\b|an hour)/i.test(s),
    );
    expect(hit, `foreign rate in: ${hit}`).toBeUndefined();
    const markup = allCopy.find((s) => /\b12(\.\d+)?\s*%/.test(s));
    expect(markup, `foreign markup in: ${markup}`).toBeUndefined();
  });

  /**
   * The consulting line has never billed an hour, so it has no averages, no
   * "most common" and no repeat clients. Every pattern below matched a real
   * string in lib/consulting.ts before 2026-08-04:
   *   "It is half the calls."                      -> share of past calls
   *   "the most common reason people call"         -> frequency of past calls
   *   "Most single-property consultations bill..." -> average of past jobs
   *   "Yes, and it is a lot of the calls."         -> share of past calls
   *   "That is most of why I get called back."     -> repeat business
   *   "Half the money people think they are..."    -> a percentage
   */
  it("makes no quantified claim about clients this practice has not had", () => {
    const claims: [RegExp, string][] = [
      [
        /\b(half|most|much|a lot|the majority)\s+(?:of\s+)?(?:the|my)\s+(?:calls|clients|money|jobs|projects|work|business)\b/i,
        "a share of calls/clients/money this practice has never had",
      ],
      [
        /\bmost common reason\s+(?:people|clients|owners|they)\b/i,
        "a frequency claim about people who have called",
      ],
      [
        /\bmost\s+[a-z-]*\s*consultations\b/i,
        "an average over consultations that have not happened",
      ],
      [
        /\b(?:get|gets|getting)\s+(?:called|hired)\s+back\b/i,
        "repeat business, from a practice with no first engagement yet",
      ],
      [/\d\s*%/, "a percentage - the module header forbids all of them"],
    ];
    for (const [re, why] of claims) {
      const hit = allCopy.find((s) => re.test(s));
      expect(hit, `${why}: ${hit}`).toBeUndefined();
    }
  });

  it("invents no testimonial, case study, license number or award", () => {
    const smells = [
      /\blicense (?:no\.?|number|#)/i,
      /\baward[- ]winning\b/i,
      /\bcertified\b/i,
      /\btestimonial\b/i,
      /\bcase stud(?:y|ies)\b/i,
      /\bguarantee(?:d)? (?:a|your) return\b/i,
    ];
    for (const re of smells) {
      const hit = allCopy.find((s) => re.test(s));
      expect(hit, `unsupported claim ${String(re)} in: ${hit}`).toBeUndefined();
    }
  });
});

describe("consulting rate and terms", () => {
  it("publishes the same rate the invoice engine bills", () => {
    expect(RATE_CENTS).toBe(DEFAULT_HOURLY_RATE_CENTS);
    expect(RATE_DISPLAY).toBe("$350.00");
    expect(RATE_SCHEMA_PRICE).toBe("350.00");
    expect(NET_TERMS_DAYS).toBe(DEFAULT_TERMS_NET_DAYS);
    expect(BILLING_INCREMENT_HUNDREDTHS).toBe(25);
  });

  it("prints the published rate on the rate sheet", () => {
    const rate = rateSheet.find((r) => r.term === "RATE");
    expect(rate?.value).toBe("$350.00 / HR");
    const terms = rateSheet.find((r) => r.term === "TERMS");
    expect(terms?.value).toBe("NET 30");
  });

  it("computes every example labor amount with the invoice engine", () => {
    // 2.50h (Consultation), then 1.75h and 1.25h (Owner's Rep) at $350.00 -
    // the engine's own order, engagement title then work date. If the rate ever
    // changes these move with it, because the module never hardcodes an amount.
    const expected = [250, 175, 125].map((h) =>
      formatCents(multiplyHoursByRate(h, RATE_CENTS)),
    );
    expect(expected).toEqual(["$875.00", "$612.50", "$437.50"]);
    const labor = sampleLines.filter((l) => l.kind === "labor");
    expect(labor.map((l) => l.amount)).toEqual(expected);
    expect(labor.every((l) => l.rate === "$350.00")).toBe(true);
  });

  /**
   * Regression: the sample table was hand-written and listed labor first with a
   * single expense last, no subtotal row and no markup row, while
   * buildInvoiceLines emits expenses -> subtotal -> markup -> labor. The note
   * under the table promised the grouped-subtotal structure that was not there,
   * and it is the one competitor feature Alex explicitly asked to beat.
   */
  it("emits the sample rows in the order the invoice engine emits them", () => {
    const kinds = sampleLines.map((l) => l.kind);

    // Reimbursables first, and the whole run of them before any labor.
    expect(kinds[0]).toBe("expense");
    const lastExpense = kinds.lastIndexOf("expense");
    const firstLabor = kinds.indexOf("labor");
    expect(firstLabor).toBeGreaterThan(lastExpense);

    // The mid-table subtotal sits directly under the rows it sums.
    expect(kinds[lastExpense + 1]).toBe("subtotal");

    // A markup row, when there is one, lands under that subtotal and above the
    // labor. It is absent today because the markup is confirm-gated and unset.
    const markup = kinds.indexOf("markup");
    if (markup !== -1) {
      expect(markup).toBeGreaterThan(lastExpense + 1);
      expect(markup).toBeLessThan(firstLabor);
    }
    expect(consultingTerms.expenseMarkupBps === null && markup === -1).toBe(
      true,
    );
  });

  it("uses the engine's own group label for reimbursables", () => {
    const expenseRows = sampleLines.filter((l) => l.kind === "expense");
    expect(expenseRows.length).toBeGreaterThanOrEqual(2);
    for (const row of expenseRows) {
      expect(row.service).toBe(EXPENSE_GROUP_LABEL);
    }
    expect(SAMPLE_EXPENSE_LABEL).toBe(EXPENSE_GROUP_LABEL);
  });

  it("numbers line items and leaves rendered subtotals unnumbered", () => {
    const numbered = sampleLines.filter((l) => l.kind !== "subtotal");
    expect(numbered.map((l) => l.n)).toEqual(numbered.map((_, i) => i + 1));
    for (const row of sampleLines.filter((l) => l.kind === "subtotal")) {
      expect(row.n).toBeNull();
    }
  });

  it("foots the sample table with the engine's own total", () => {
    const lineTotal = sampleLines
      .filter((l) => l.kind !== "subtotal")
      .reduce((sum, l) => sum + Number(l.amount.replace(/[$,]/g, "")) * 100, 0);
    expect(sampleTotalLabel).toBe(formatCents(Math.round(lineTotal)));
  });

  it("makes every clause of the note true of the table above it", () => {
    const note = ratesPage.sampleNote;
    expect(note).toContain("grouped and subtotalled");
    expect(sampleLines.some((l) => l.kind === "subtotal")).toBe(true);
    // With the markup unset the note may only speak conditionally about it.
    if (consultingTerms.expenseMarkupBps === null) {
      expect(note).toMatch(/when your engagement letter sets a markup/i);
    }
  });

  it("names no client, address or engagement in the example lines", () => {
    const smells =
      /\b(LLC|Inc\.|Street|St\.|Ave|Avenue|Road|Rd\.|Anytown \d)/;
    for (const line of sampleLines) {
      expect(smells.test(line.description)).toBe(false);
    }
    expect(ratesPage.sampleBadge).toContain("ILLUSTRATION ONLY");
  });
});

describe("confirm-gated commercial terms", () => {
  const allOff: ConsultingTerms = {
    expenseMarkupBps: null,
    minimumBlockHundredths: null,
    travelPolicy: null,
    retainerPolicy: null,
    unusedHoursPolicy: null,
  };

  it("ships with every unconfirmed term unset", () => {
    // Flipping one of these is a commercial commitment. This test is here so a
    // change is deliberate and reviewed, not so it can never happen.
    expect(consultingTerms).toEqual(allOff);
  });

  it("states no markup percentage while the markup is unset", () => {
    const sentence = markupSentence(allOff);
    expect(sentence).toContain("engagement letter");
    expect(/\d+(\.\d+)?%/.test(sentence)).toBe(false);
  });

  it("states the markup once it is confirmed", () => {
    expect(markupSentence({ ...allOff, expenseMarkupBps: 1000 })).toContain(
      "10%",
    );
    expect(markupSentence({ ...allOff, expenseMarkupBps: 750 })).toContain(
      "7.5%",
    );
  });

  it("renders nothing for a minimum or travel policy while unset", () => {
    expect(minimumSentence(allOff)).toBeNull();
    expect(travelSentence(allOff)).toBeNull();
    expect(minimumSentence({ ...allOff, minimumBlockHundredths: 200 })).toBe(
      "Engagements start at a 2-hour block.",
    );
  });

  it("drops gated FAQ entries entirely rather than hedging them", () => {
    const off = buildRatesFaq(allOff);
    expect(off).toHaveLength(4);
    expect(off.some((f) => f.question.includes("travel"))).toBe(false);
    expect(off.some((f) => f.question.includes("minimum"))).toBe(false);

    const on = buildRatesFaq({
      ...allOff,
      travelPolicy:
        "Travel outside the Anytown metro bills at the hourly rate.",
      minimumBlockHundredths: 200,
      unusedHoursPolicy: "Unused hours in a monthly block do not roll over.",
    });
    expect(on).toHaveLength(7);
  });

  it("uses the confirmed retainer answer in place of the default", () => {
    const answerOff = buildRatesFaq(allOff).find(
      (f) => f.question === "Do I pay before you start?",
    )?.answer;
    expect(answerOff).toContain("engagement letter");

    const answerOn = buildRatesFaq({
      ...allOff,
      retainerPolicy: "A two-hour deposit is due before the first site visit.",
    }).find((f) => f.question === "Do I pay before you start?")?.answer;
    expect(answerOn).toBe(
      "A two-hour deposit is due before the first site visit.",
    );
  });
});

/**
 * THE REMEDY NEEDS A GUARD OF ITS OWN.
 *
 * `public-claims.test.ts` bans the regulated-role assertions - "owns the date",
 * "I run the owner's side", "decide on your behalf". Every one of those is a
 * NEGATIVE check, and a negative check is satisfied by absence. Deleting the
 * boundary paragraph outright therefore breaks nothing: measured on 2026-08-10
 * by removing the field from `projectManagement` and running the suite, which
 * returned 608/608 green with the only affirmative disclaimer on the site gone.
 *
 * The eight regulated-role patterns were separately mutation-tested the same
 * day and all eight tripped, so the banning half works. This is the other half.
 *
 * The boundary paragraph is the single place in body copy - not Terms, not a
 * tooltip, not metadata - where a reader is told this practice is not the
 * contractor, construction manager, or superintendent. the state licensing statute
 * reaches "offering to engage", which is why the statement has to be where the
 * offer is made and why it has to keep being there. It is not a licensure
 * determination; that question is open and going to the state licensing board.
 */
describe("the advisory scope boundary", () => {
  const advisory = getConsultingService("project-management");

  it("is stated on the service a reader could otherwise mistake for construction management", () => {
    expect(
      advisory,
      "the owner's-advisory service is gone entirely",
    ).toBeDefined();
    expect(
      advisory!.boundary,
      "the owner's-advisory service ships with no scope boundary",
    ).toBeTruthy();
  });

  it("disclaims each regulated role by name, and says who decides", () => {
    const text = (advisory!.boundary ?? "").toLowerCase();
    for (const role of [
      "contractor",
      "construction manager",
      "superintendent",
    ]) {
      expect(text, `the boundary never names "${role}"`).toContain(role);
    }
    expect(text, "the boundary never says the owner decides").toMatch(
      /\byou decide\b/,
    );
  });

  /**
   * Stored is not shipped. The paragraph renders behind `service.boundary ?`,
   * so removing that one expression leaves the data intact, every other test
   * green, and the page silent.
   *
   * This reads source rather than rendered HTML: the suite runs before `next
   * build`, so there is no delivered page to open at this point. That makes the
   * check weaker than the thing it stands in for, so it first proves it opened
   * the real component - a check that cannot show it looked at the right file
   * is worth nothing, and "the string is absent" is exactly the assertion a
   * wrong path satisfies for free.
   */
  it("is rendered by the service page, not merely stored", () => {
    const page = join(
      process.cwd(),
      "app",
      "(marketing)",
      "consulting",
      "[slug]",
      "page.tsx",
    );
    expect(existsSync(page), `the service page is not at ${page}`).toBe(true);

    const source = readFileSync(page, "utf8");
    expect(source, "opened a file that is not the service page").toContain(
      "export default async function ConsultingServicePage",
    );
    expect(
      source,
      "the service page no longer renders service.boundary",
    ).toContain("service.boundary");
  });
});
