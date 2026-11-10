/**
 * The published rate, in every shape the site needs to say it.
 *
 * WHY THIS EXISTS
 * Until now the rate was a module-level constant, so `RATE_DISPLAY` and friends
 * were computed once when the module was first imported. That is fine for a
 * number that only changes in a deploy, and wrong the moment Alex can change
 * it himself from /admin/settings: the invoicing engine picked up the new rate
 * and the public marketing pages kept serving the number baked in at build.
 * Two effective rates, one of them a promise to a prospect.
 *
 * So the rate is now a VALUE that flows from the database through the page,
 * and this module is the only place that knows how to render one. Every surface
 * takes a PublishedRate and reads a field off it. Nothing retypes a number, and
 * nothing spells one out by hand.
 *
 * WHY THE WORDS ARE DERIVED TOO
 * /consulting/rates headlines the rate as "THREE FIFTY" and the consulting hub
 * says "Three hundred fifty dollars an hour" in prose. Those were literal
 * strings. Raise the rate to $400 and the page says four hundred in the panel
 * and THREE FIFTY in the headline above it - a worse failure than a stale
 * number, because it reads as a bait-and-switch rather than an oversight.
 *
 * Both word forms are null outside the range that spells cleanly, and every
 * caller falls back to the numeral. A rate of $412.50 renders "$412.50 AN
 * HOUR." That is less pretty than "FOUR TWELVE FIFTY" and it is never wrong,
 * which is the trade this codebase makes everywhere else.
 */

import { assertSafeCents, formatCents, formatCentsBare } from "@/lib/invoicing/money";

export type PublishedRate = {
  /** Integer cents. The number every other field is derived from. */
  cents: number;
  /** "$350.00". Full precision, matching the invoice. */
  display: string;
  /** "$350" for whole dollars, "$412.50" otherwise. For tight labels. */
  compact: string;
  /** "350.00" for the JSON-LD UnitPriceSpecification. A string on purpose. */
  schemaPrice: string;
  /** "THREE FIFTY" for a display headline. Null when it does not spell short. */
  headlineWords: string | null;
  /** "three hundred fifty dollars" for prose. Null outside the spelled range. */
  proseWords: string | null;
};

const ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

/** 0 -> "", 5 -> "five", 42 -> "forty-two", 15 -> "fifteen". */
function spellUnder100(n: number): string {
  if (n < 20) return ONES[n];
  const tens = (n - (n % 10)) / 10;
  const rest = n % 10;
  return rest === 0 ? TENS[tens] : `${TENS[tens]}-${ONES[rest]}`;
}

/** 350 -> "three hundred fifty", 7 -> "seven", 100 -> "one hundred". */
function spellUnder1000(n: number): string {
  const rest = n % 100;
  const hundreds = (n - rest) / 100;
  if (hundreds === 0) return spellUnder100(rest);
  const head = `${ONES[hundreds]} hundred`;
  return rest === 0 ? head : `${head} ${spellUnder100(rest)}`;
}

/**
 * The prose form. 350 -> "three hundred fifty", 1200 -> "one thousand two
 * hundred". Null above 9,999 dollars, where nobody is publishing an hourly
 * rate and the spelling stops being worth the code.
 */
function spellDollars(dollars: number): string | null {
  if (dollars < 1 || dollars > 9999) return null;
  const rest = dollars % 1000;
  const thousands = (dollars - rest) / 1000;
  if (thousands === 0) return spellUnder1000(rest);
  const head = `${ONES[thousands]} thousand`;
  return rest === 0 ? head : `${head} ${spellUnder1000(rest)}`;
}

/**
 * The headline form: how a person says the price out loud.
 *
 * 350 -> "three fifty", 400 -> "four hundred", 375 -> "three seventy-five".
 * Null for anything outside 100-999 and for 301-309, where "three oh five" is
 * how you read a room number, not a rate.
 */
function spellHeadline(dollars: number): string | null {
  if (dollars < 100 || dollars > 999) return null;
  const rest = dollars % 100;
  const hundreds = (dollars - rest) / 100;
  if (rest === 0) return `${ONES[hundreds]} hundred`;
  if (rest < 10) return null;
  return `${ONES[hundreds]} ${spellUnder100(rest)}`;
}

/**
 * Every published form of one rate. Pure - give it cents, get strings.
 *
 * Throws on a non-integer or out-of-range value rather than rendering
 * something plausible, same as the rest of the money path.
 */
export function buildPublishedRate(cents: number): PublishedRate {
  const safe = assertSafeCents(cents);
  const wholeDollars = safe % 100 === 0 ? safe / 100 : null;

  return {
    cents: safe,
    display: formatCents(safe),
    // formatCents first, then drop a trailing ".00", so the thousands
    // separator stays correct: "$1,500", never "$1500".
    compact:
      wholeDollars === null
        ? formatCents(safe)
        : formatCents(safe).replace(/\.00$/, ""),
    schemaPrice: formatCentsBare(safe),
    headlineWords:
      wholeDollars === null
        ? null
        : (spellHeadline(wholeDollars)?.toUpperCase() ?? null),
    proseWords:
      wholeDollars === null
        ? null
        : (() => {
            const words = spellDollars(wholeDollars);
            return words === null ? null : `${words} dollars`;
          })(),
  };
}

/**
 * The headline string a hero should print: the spelled form when the number
 * spells, the numeral when it does not. Callers should not re-implement this
 * fallback and quietly disagree about it.
 */
export function rateHeadline(rate: PublishedRate): string {
  return rate.headlineWords ?? rate.compact;
}

/**
 * The prose fragment for a sentence: "Three hundred fifty dollars an hour" vs
 * "$412.50 an hour". Sentence-cased, because every current caller starts a
 * sentence with it.
 */
export function rateProseSentenceStart(rate: PublishedRate): string {
  const words = rate.proseWords;
  if (words === null) return rate.display;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
