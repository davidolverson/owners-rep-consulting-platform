/**
 * Published rate and engagement terms for the consulting practice, plus the
 * CONFIRM-GATED terms Alex has not signed off on yet.
 *
 * THE GATE
 * Every field on `consultingTerms` is null by default and every sentence that
 * depends on one renders NOTHING (or a truthful fallback) while it is null.
 * This is the same pattern as lib/queries/testimonials.ts and the empty
 * `defaultPaymentInstructions` in lib/invoicing/settings.ts: ship the structure,
 * light the content up when the human confirms it.
 *
 * The reference invoice this practice was modelled on carried a 12% expense
 * markup at $275/hr. Those are ANOTHER FIRM'S numbers and must never appear on
 * this site. Alex's rate is whatever /admin/settings holds; the markup is
 * whatever his signed engagement letter says, which today is nothing.
 *
 * WHY THE RATE IS A PARAMETER AND NOT A CONSTANT HERE
 * The rate a client reads on /consulting/rates and the rate the invoice engine
 * bills at are the same number or the site is lying. They used to be the same
 * number by both reading DEFAULT_HOURLY_RATE_CENTS - which held right up until
 * Alex could change the rate himself from /admin/settings, at which point the
 * engine followed him and this file did not (DEGRADED-002). So every sheet that
 * quotes a price is now a builder taking a `PublishedRate`, and the page hands
 * it one from `getPublishedRate()` at request time.
 */

import type { FaqEntry } from "@/lib/consulting";
import { formatIsoUs } from "@/lib/invoicing/dates";
import {
  buildInvoiceLines,
  EXPENSE_GROUP_LABEL,
  groupForDisplay,
  type DraftLine,
} from "@/lib/invoicing/math";
import { formatBps, formatCents, formatHours } from "@/lib/invoicing/money";
import { DEFAULT_TERMS_NET_DAYS } from "@/lib/invoicing/settings";
import { rateHeadline, type PublishedRate } from "@/lib/rate";

// ---- Known, safe to publish ------------------------------------------------

/** 25 hundredths of an hour. Matches the CHECK constraint on time entries. */
export const BILLING_INCREMENT_HUNDREDTHS = 25;
export const BILLING_INCREMENT_DISPLAY = formatHours(
  BILLING_INCREMENT_HUNDREDTHS,
);

/**
 * ⚠️ A CONSTANT ON PURPOSE, AND NOT THE SAME SHAPE AS DEGRADED-002.
 *
 * This looks like the rate did before it was wired: a compile-time value
 * printed on public pages. The difference is that there is exactly ONE source
 * for it. `lib/validators/settings.ts` validates `hourlyRate` and nothing else,
 * so /admin/settings cannot move the default net terms; it changes only in a
 * deploy, and the same deploy moves this copy with it. DEGRADED-002 was two
 * sources disagreeing, not a constant existing.
 *
 * `engagements.defaultTermsNetDays` is a per-client NEGOTIATED term, not an
 * override of this default, and the published copy already defers to it in
 * words: "The terms that bind are the ones in your signed engagement letter."
 *
 * ⛔ IF AN ADMIN CONTROL FOR NET TERMS IS EVER ADDED, this becomes DEGRADED-002
 * exactly, and every surface below has to move to a request-time read the same
 * way the rate did. Wire the pages in the SAME commit that adds the control.
 */
export const NET_TERMS_DAYS = DEFAULT_TERMS_NET_DAYS;

// ---- Confirm-required. ALL NULL UNTIL ALEX CONFIRMS ----------------------

export type ConsultingTerms = {
  /**
   * TODO(alex): expense markup, in BASIS POINTS to match the invoice engine
   * (1200 = 12%). Null renders "set in your engagement letter", which is true
   * today because lib/invoicing/settings.ts defaults the markup to zero.
   */
  expenseMarkupBps: number | null;
  /** TODO(alex): minimum billable block, in hundredths of an hour (200 = 2h). */
  minimumBlockHundredths: number | null;
  /** TODO(alex): travel and mileage policy outside the Anytown metro. */
  travelPolicy: string | null;
  /** TODO(alex): deposit or retainer required before the first hour. */
  retainerPolicy: string | null;
  /** TODO(alex): do unused hours in a monthly block roll over or expire. */
  unusedHoursPolicy: string | null;
};

/**
 * DO NOT INVENT A VALUE HERE. Each one is a commercial commitment that binds
 * Alex the moment it renders. Flip a field only when he has said the number
 * out loud, and re-read /consulting/rates afterwards.
 */
export const consultingTerms: ConsultingTerms = {
  expenseMarkupBps: null,
  minimumBlockHundredths: null,
  travelPolicy: null,
  retainerPolicy: null,
  unusedHoursPolicy: null,
};

// ---- Gated sentences -------------------------------------------------------

/**
 * Always returns a sentence: the ungated version is still true, it just points
 * at the engagement letter instead of quoting a percentage.
 */
export function markupSentence(terms: ConsultingTerms): string {
  if (terms.expenseMarkupBps === null) {
    return "Markup on reimbursable expenses is set in your engagement letter and shown as its own line on every invoice.";
  }
  return `Reimbursable expenses carry a ${formatBps(terms.expenseMarkupBps)} markup, shown as its own line on every invoice.`;
}

/** Null means the page renders no minimum at all, which is the honest default. */
export function minimumSentence(terms: ConsultingTerms): string | null {
  if (terms.minimumBlockHundredths === null) return null;
  return `Engagements start at a ${formatHours(terms.minimumBlockHundredths)}-hour block.`;
}

export function travelSentence(terms: ConsultingTerms): string | null {
  return terms.travelPolicy;
}

export function retainerSentence(terms: ConsultingTerms): string | null {
  return terms.retainerPolicy;
}

export function unusedHoursSentence(terms: ConsultingTerms): string | null {
  return terms.unusedHoursPolicy;
}

// ---- Rate sheet ------------------------------------------------------------

export type RateRow = { term: string; value: string; note: string };

export function buildRateSheet(rate: PublishedRate): RateRow[] {
  return [
    {
      term: "RATE",
      value: `${rate.display} / HR`,
      note: "Flat. Same rate for a phone call, a site walk, and a bid review.",
    },
    {
      term: "INCREMENT",
      value: `${BILLING_INCREMENT_DISPLAY} HR`,
      note: "Billed to the quarter hour. A twelve-minute call is 0.25, not 1.0.",
    },
    {
      term: "TERMS",
      value: `NET ${NET_TERMS_DAYS}`,
      note: `Invoice dated the day it is sent, due ${NET_TERMS_DAYS} days later. The due date is printed on the invoice.`,
    },
    {
      term: "EXPENSES",
      value: "AT COST + MARKUP",
      note: "Receipts pass through at what they cost, with the markup shown as its own line, never buried in an hourly total.",
    },
  ];
}

// ---- Example line items ----------------------------------------------------

export type SampleLineKind = "expense" | "subtotal" | "markup" | "labor";

export type SampleLine = {
  /** 1-based position, exactly as the document numbers it. Null on a subtotal:
   *  a rendered subtotal is not a line item and the engine does not number it. */
  n: number | null;
  kind: SampleLineKind;
  date: string;
  /** The printed "Product or service" text, or the subtotal's own label. */
  service: string;
  description: string;
  qty: string;
  rate: string;
  amount: string;
};

/**
 * ILLUSTRATION ONLY, AND BUILT BY THE REAL ENGINE.
 *
 * This table is the page that SELLS the invoice, so it has to be the invoice.
 * It used to be hand-written and disagreed with the engine on the one feature
 * Alex explicitly asked to beat: the reference invoice's mid-table expense
 * subtotal with the markup line under it. It listed labor first, one expense
 * last, no subtotal row and no markup row, while buildInvoiceLines emits
 * expenses -> subtotal -> markup -> labor grouped per engagement. A prospect
 * comparing the sample with the invoice they actually received saw two
 * different documents.
 *
 * So the rows below come OUT of buildInvoiceLines and groupForDisplay, the same
 * two functions the admin and the printed sheet run. Order, grouping, subtotal
 * placement and every amount are the engine's, not this file's, and the test
 * asserts the kinds arrive in the order the engine emits.
 *
 * It takes the live rate for the same reason: a sample invoice billing an hour
 * at a rate the client will not be charged is the most expensive place on the
 * site to be out of date.
 *
 * No address, no client name, no engagement name that could read as a real
 * project: the point of the table is the LEVEL OF DETAIL in a line item, and
 * that survives losing every identifying particular.
 */
const SAMPLE_OWNERS_REP = "sample-owners-rep";
const SAMPLE_CONSULTATION = "sample-consultation";

/**
 * The markup the sample bills at. Null (the shipped state) means ZERO, so no
 * markup row is emitted and the page promises no percentage nobody has agreed
 * to. Set consultingTerms.expenseMarkupBps and the row appears, priced by
 * applyMarkupBps inside buildInvoiceLines.
 */
const SAMPLE_MARKUP_BPS = consultingTerms.expenseMarkupBps ?? 0;

export type SampleInvoice = { lines: SampleLine[]; totalLabel: string };

export function buildSampleInvoice(rate: PublishedRate): SampleInvoice {
  const build = buildInvoiceLines({
    expenses: [
      {
        id: "sample-expense-1",
        engagementId: SAMPLE_OWNERS_REP,
        engagementTitle: "Owner's Rep",
        expenseDate: "2026-08-06",
        description:
          "County permit and plan-review fee paid on the owner's behalf. Receipt attached.",
        vendor: null,
        amountCents: 41_200,
        markupApplies: true,
      },
      {
        id: "sample-expense-2",
        engagementId: SAMPLE_OWNERS_REP,
        engagementTitle: "Owner's Rep",
        expenseDate: "2026-08-07",
        description:
          "Third-party moisture testing on the north wall, ordered at the owner's direction. Receipt attached.",
        vendor: null,
        amountCents: 27_500,
        markupApplies: true,
      },
    ],
    timeEntries: [
      {
        id: "sample-time-1",
        engagementId: SAMPLE_OWNERS_REP,
        engagementTitle: "Owner's Rep",
        engagementHourlyRateCents: rate.cents,
        workDate: "2026-08-04",
        description:
          "Site walk at framing inspection. Punched three open items, photographed each, wrote the field report same day.",
        hoursHundredths: 175,
        rateCentsOverride: null,
      },
      {
        id: "sample-time-2",
        engagementId: SAMPLE_OWNERS_REP,
        engagementTitle: "Owner's Rep",
        engagementHourlyRateCents: rate.cents,
        workDate: "2026-08-06",
        description:
          "Reviewed draw 3 against work in place. Two line items billed but not installed; recommended holding that portion pending.",
        hoursHundredths: 125,
        rateCentsOverride: null,
      },
      {
        id: "sample-time-3",
        engagementId: SAMPLE_CONSULTATION,
        engagementTitle: "Consultation",
        engagementHourlyRateCents: rate.cents,
        workDate: "2026-08-07",
        description:
          "Leveled three bids to one written scope. Two excluded the electrical panel; flagged before comparison.",
        hoursHundredths: 250,
        rateCentsOverride: null,
      },
    ],
    markupBps: SAMPLE_MARKUP_BPS,
  });

  return {
    lines: toSampleLines(build.lines),
    totalLabel: formatCents(build.totals.totalCents),
  };
}

function sampleKind(line: DraftLine): SampleLineKind {
  if (line.kind === "labor") return "labor";
  if (line.kind === "markup") return "markup";
  return "expense";
}

function toSampleLines(lines: readonly DraftLine[]): SampleLine[] {
  const out: SampleLine[] = [];
  let index = 0;
  for (const group of groupForDisplay(lines)) {
    for (const row of group.rows) {
      index += 1;
      out.push({
        n: index,
        kind: sampleKind(row),
        date: row.lineDate ? formatIsoUs(row.lineDate) : "",
        service: group.label,
        description: row.description,
        qty: formatHours(row.quantityHundredths),
        rate: formatCents(row.unitRateCents),
        amount: formatCents(row.amountCents),
      });
    }
    if (group.showSubtotal) {
      out.push({
        n: null,
        kind: "subtotal",
        date: "",
        service: `Subtotal / ${group.label}`,
        description: "",
        qty: "",
        rate: "",
        amount: formatCents(group.subtotalCents),
      });
    }
  }
  return out;
}

/** The label the engine prints over a reimbursable group. Never retyped. */
export const SAMPLE_EXPENSE_LABEL = EXPENSE_GROUP_LABEL;

// ---- Page copy -------------------------------------------------------------

export type RatesPageCopy = ReturnType<typeof buildRatesPage>;

export function buildRatesPage(rate: PublishedRate) {
  return {
    eyebrowSheet: "SHT CON-05 / RATE & TERMS",
    eyebrowRight: "PUBLISHED",
    /**
     * "THREE FIFTY" while the rate spells, the numeral when it does not. It was a
     * literal string until the rate became editable, which meant raising the rate
     * left the hero headline quoting the old price directly above a rate sheet
     * quoting the new one - a worse failure than a stale number, because it reads
     * as a bait-and-switch rather than an oversight.
     */
    h1: rateHeadline(rate),
    h1Accent: "AN HOUR.",
    metaTitle: "Consulting Rate & Engagement Terms",
    metaDescription: `Published rate and engagement terms: ${rate.display} per hour flat, billed to the quarter hour, Net ${NET_TERMS_DAYS}, expenses at cost with the markup on its own line.`,
    ogImage: "/img/projects/midtown-bath-after.jpg",
    lede: "One rate, published. No retainer tiers, no percentage of your budget, and no separate consulting rate that turns out to be a different number when the invoice arrives.",

    howTimeIsTracked: {
      headline: "WHAT A LINE ITEM",
      headlineAccent: "LOOKS LIKE.",
      body: "Every hour on your invoice is a line: a date, the engagement name, the hours, the rate, and a sentence saying what I did. Not consulting services, 40 hours. If you cannot tell what you paid for, it is not an invoice, it is a bill.",
    },
    sampleBadge: "EXAMPLE LINES - ILLUSTRATION ONLY",
    /**
     * Every clause here has to be true of the table above it, which is now built
     * by the invoice engine. The markup clause is conditional in wording because
     * the markup is confirm-gated and unset today, so no markup row is emitted.
     */
    sampleNote:
      "Illustration of the format, not a real engagement. These rows come out of the same code that builds your invoice: reimbursable receipts are grouped and subtotalled on their own, and when your engagement letter sets a markup it lands as its own line under that subtotal, never buried in an hourly total.",

    whatTriggersAnExpense: [
      "County or city permit and plan-review fees paid on your behalf",
      "Printing, plan reproduction, and recording fees",
      "Third-party reports you ask me to order: inspection, testing, survey",
      // Was "Travel outside the Anytown metro service area", which named a
      // service area on a public page. The expense rule is real and unchanged;
      // it is stated from the base rather than from a boundary.
      "Travel to your project from Anytown",
      "Anything else you approve in writing before I spend it",
    ],
    whatIsNeverAnExpense: [
      // Two edits. "inside the Anytown metro" read as a coverage boundary, and
      // "my insurance" is a positive insurance claim with no certificate behind
      // it. Overhead being in the rate is the point of the line and it stands.
      "My phone, my truck around Anytown, my software, my overhead. That is in the rate.",
      "Anything I did not clear with you first.",
      "A markup on my own time. The markup applies to receipts, never to hours.",
    ],

    engagementLetterCloser:
      "Everything on this page is how I work by default. The terms that bind are the ones in your signed engagement letter. That is the document that governs, and you get it before anyone starts a clock.",
    engagementLetterStamp: { line1: "THE LETTER", line2: "GOVERNS" },
  };
}

/**
 * FAQ for /consulting/rates. Entries that depend on an unconfirmed term are
 * absent entirely rather than hedged, so the page reads complete with every
 * gate off.
 */
export function buildRatesFaq(terms: ConsultingTerms): FaqEntry[] {
  const entries: FaqEntry[] = [
    {
      question: "Do you take a percentage of the project instead?",
      answer:
        "No. Hourly only. A percentage fee pays your representative more the more your project costs, and you should not have to wonder whether that is why the number went up.",
    },
    {
      question: "What if the hours run over the estimate?",
      answer:
        "You hear about it before they do, not after. If we agreed on eight hours and hour seven says it needs twelve, you find out at hour seven and you decide.",
    },
    {
      question: "Do I pay before you start?",
      answer:
        terms.retainerPolicy ??
        "You will know the estimated hours before I start, and nothing bills until we have agreed there is an engagement. Payment timing is set in the engagement letter.",
    },
    {
      question: "How do I pay?",
      answer:
        "Bank transfer or check. Every invoice carries its own due date and payment instructions.",
    },
  ];

  const travel = travelSentence(terms);
  if (travel) {
    entries.push({ question: "Does travel bill?", answer: travel });
  }

  const minimum = minimumSentence(terms);
  if (minimum) {
    entries.push({ question: "Is there a minimum?", answer: minimum });
  }

  const unused = unusedHoursSentence(terms);
  if (unused) {
    entries.push({
      question: "What happens to hours I do not use?",
      answer: unused,
    });
  }

  return entries;
}
