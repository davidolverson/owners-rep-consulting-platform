/**
 * The entire money and hours vocabulary. Pure, zero imports, no dependencies.
 *
 * WHY BIGINT FOR EVERY INTERMEDIATE
 * Money is stored as an integer number of cents and hours as an integer number
 * of hundredths of an hour, so the only place a fraction can appear is the
 * divide at the end of a multiply (`hours * rate / 100`, `base * bps / 10000`).
 * Those products reach 1e10 and beyond. Doing them in `number` means arguing
 * about float64 exactness at every call site; doing them in BigInt removes the
 * argument entirely, and BigInt is a language builtin so it costs nothing
 * against the no-new-dependencies rule. Values re-enter `number` only through
 * assertSafeCents(), which rejects anything non-integer or out of range.
 *
 * WHY PARSING REFUSES RATHER THAN ROUNDS
 * parseDollarsToCents("1.555") is an ERROR, not $1.56. A money field that
 * silently changes what someone typed is how a wrong number reaches a client.
 * (The sibling failure that motivates this: a controlled input that re-derived
 * its value by parsing its own state ate the decimal point and published
 * "22.50" as $2,250.)
 *
 * THE ONE ROUNDING RULE
 * divRoundHalfAwayFromZero. For non-negative values it is identical to half-up,
 * which is what an invoice reader expects: .5 goes up, not to the nearest even.
 * Away-from-zero rather than plain half-up gives f(-x) === -f(x), so a credit or
 * reversal line mirrors its positive counterpart exactly instead of drifting a
 * cent. Every money divide in the codebase goes through this one function.
 */

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/**
 * BigInt CONSTANTS, not `0n` / `100n` literals.
 *
 * tsconfig targets ES2017, where the `n` literal suffix is a compile error
 * ("BigInt literals are not available when targeting lower than ES2020"). The
 * BigInt *runtime* is available - `lib` includes esnext and Node 22 has had it
 * for years - so only the literal SYNTAX is off limits. tsconfig.json is shared
 * with every other page and component in this app, so it is not this module's
 * to bump.
 */
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);
const TEN_THOUSAND = BigInt(10_000);

/**
 * THE CEILING IS THE COLUMN, NOT A ROUND NUMBER.
 *
 * Every `_cents` column in lib/db/schema/invoicing.ts is a Postgres `integer`,
 * which stops at 2,147,483,647 = $21,474,836.47. The previous ceiling here was
 * $100,000,000.00 - about 4.7x that - so a $30,000,000.00 expense (or a
 * mistyped $21,474,836.48) passed every Zod schema, reached the INSERT, and
 * came back as a raw "integer out of range" that the action's catch turned into
 * "Couldn't save that expense. Nothing was written." with no field and no
 * reason. A validator that accepts what the database will refuse is not a
 * validator.
 *
 * tests/invoicing/money.test.ts asserts this against PG_INTEGER_MAX, so raising
 * it requires moving the columns to bigint first.
 */
export const PG_INTEGER_MAX = 2_147_483_647;

/** $21,474,836.47. A typo guard AND the real storage limit, deliberately. */
export const MAX_CENTS = PG_INTEGER_MAX;

/** 24 hours. Anything more on one entry is a typo, not a day of work. */
export const MAX_HOURS_HUNDREDTHS = 2400;

/**
 * Gate for every value re-entering `number` from BigInt, and for every value
 * arriving from a caller. Throws loudly rather than letting a fat-fingered rate
 * produce a silently valid nonsense invoice.
 */
export function assertSafeCents(value: number | bigint): number {
  const n = typeof value === "bigint" ? Number(value) : value;
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new Error(`Money must be an integer number of cents, got: ${String(value)}`);
  }
  if (n > MAX_CENTS || n < -MAX_CENTS) {
    throw new Error(`Money out of range (max +/- ${MAX_CENTS} cents): ${n}`);
  }
  return n;
}

/**
 * Integer divide, rounding a tie away from zero.
 *
 *   7n / 2n   ->  4n   (3.5 rounds up)
 *  -7n / 2n   -> -4n   (-3.5 rounds down, mirroring the positive case)
 *   5n / 2n   ->  3n
 *   4n / 2n   ->  2n   (exact, untouched)
 */
export function divRoundHalfAwayFromZero(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator === ZERO) {
    throw new Error("divRoundHalfAwayFromZero: denominator must not be zero");
  }
  const negative = numerator < ZERO !== denominator < ZERO;
  const n = numerator < ZERO ? -numerator : numerator;
  const d = denominator < ZERO ? -denominator : denominator;
  const quotient = n / d;
  const remainder = n % d;
  const rounded = remainder * TWO >= d ? quotient + ONE : quotient;
  return negative ? -rounded : rounded;
}

// ---- Parsing ---------------------------------------------------------------

/**
 * Digits and an optional 1-2 place fraction, after sign/$/comma stripping.
 * A bare ".25" is accepted - people type it - and splits to whole "" which
 * BigInt("") reads as 0.
 */
const DOLLAR_BODY = /^(\d{1,12}(\.\d{1,2})?|\.\d{1,2})$/;
const GROUPED_DOLLARS = /^\d{1,3}(,\d{3})+(\.\d+)?$/;
const TOO_MANY_DECIMALS = /\.\d{3,}$/;

type SignedBody = { sign: 1 | -1; body: string };

function stripSignAndSymbol(raw: string): SignedBody {
  let body = raw.trim();
  let sign: 1 | -1 = 1;
  // A single sign may appear before or after the dollar symbol.
  const symbolFirst = body.startsWith("$");
  if (symbolFirst) body = body.slice(1).trimStart();
  if (body.startsWith("-") || body.startsWith("+")) {
    if (body.startsWith("-")) sign = -1;
    body = body.slice(1).trimStart();
  }
  if (!symbolFirst && body.startsWith("$")) body = body.slice(1).trimStart();

  // Strip only valid thousands separators. Leave "1,25" and "22 50" invalid.
  if (GROUPED_DOLLARS.test(body)) body = body.replace(/,/g, "");
  return { sign, body };
}

/**
 * "22.50" -> 2250 · "22.5" -> 2250 · "22" -> 2200 · "$1,234.50" -> 123450
 * "-25" -> -2500 · "1.555" -> error · "" -> error · "abc" -> error
 */
export function parseDollarsToCents(raw: string): ParseResult<number> {
  const { sign, body } = stripSignAndSymbol(raw);
  if (body === "") return { ok: false, error: "Enter an amount." };
  if (TOO_MANY_DECIMALS.test(body)) {
    return { ok: false, error: "Use at most two decimal places." };
  }
  if (!DOLLAR_BODY.test(body)) {
    return { ok: false, error: "Enter a dollar amount like 1,234.50." };
  }
  const [whole, fraction = ""] = body.split(".");
  const cents =
    BigInt(whole) * HUNDRED + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  const signed = sign === -1 ? -cents : cents;
  if (signed > BigInt(MAX_CENTS) || signed < BigInt(-MAX_CENTS)) {
    // Name the ceiling. "Too large" sends someone back to the same field with
    // no idea which digit to remove.
    return {
      ok: false,
      error: `Enter an amount between -${formatCents(MAX_CENTS)} and ${formatCents(MAX_CENTS)}.`,
    };
  }
  return { ok: true, value: Number(signed) };
}

const HOURS_DECIMAL = /^(\d{1,3}(\.\d{1,2})?|\.\d{1,2})$/;
const HOURS_CLOCK = /^(\d{1,2}):([0-5]\d)$/;
const QUARTER_HOUR_MESSAGE = "Log time in quarter-hour steps (0.25).";

/**
 * "8.25" -> 825 · "11" -> 1100 · "0.5" -> 50 · "8:15" -> 825
 * "8.3" -> error (not a quarter hour) · "0" -> error · "25" -> error
 *
 * The quarter-hour rule is a real business rule, not formatting: it matches the
 * CHECK constraint on time_entries.hours_hundredths, so a value that passes here
 * is a value the database will accept.
 */
export function parseHoursToHundredths(raw: string): ParseResult<number> {
  const input = raw.trim().replace(/\s+/g, "").replace(/h$/i, "");
  if (input === "") return { ok: false, error: "Enter the hours worked." };

  const clock = HOURS_CLOCK.exec(input);
  let hundredths: number;
  if (clock) {
    const hours = Number(clock[1]);
    const minutes = Number(clock[2]);
    if (minutes % 15 !== 0) return { ok: false, error: QUARTER_HOUR_MESSAGE };
    hundredths = hours * 100 + (minutes / 15) * 25;
  } else {
    if (TOO_MANY_DECIMALS.test(input)) {
      return { ok: false, error: "Use at most two decimal places." };
    }
    if (!HOURS_DECIMAL.test(input)) {
      return { ok: false, error: "Enter hours like 1.5, 8.25, or 8:15." };
    }
    const [whole, fraction = ""] = input.split(".");
    hundredths = Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
  }

  if (hundredths <= 0) return { ok: false, error: "Hours must be more than zero." };
  if (hundredths % 25 !== 0) return { ok: false, error: QUARTER_HOUR_MESSAGE };
  if (hundredths > MAX_HOURS_HUNDREDTHS) {
    return { ok: false, error: "That is more than 24 hours on one entry." };
  }
  return { ok: true, value: hundredths };
}

/**
 * "12" -> 1200 bps · "12.5" -> 1250 · "0" -> 0 · "100" -> 10000
 * "12.555" -> error · "101" -> error · "-1" -> error
 *
 * Percent-with-two-decimals maps exactly onto basis points, which is precisely
 * why markup is stored as bps: there is no float percent anywhere.
 */
export function parsePercentToBps(raw: string): ParseResult<number> {
  const input = raw.trim().replace(/\s+/g, "").replace(/%$/, "");
  if (input === "") return { ok: false, error: "Enter a percentage." };
  if (TOO_MANY_DECIMALS.test(input)) {
    return { ok: false, error: "Use at most two decimal places." };
  }
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(input)) {
    return { ok: false, error: "Enter a percentage like 12 or 12.5." };
  }
  const [whole, fraction = ""] = input.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
  if (bps > 10_000) {
    return { ok: false, error: "Markup cannot exceed 100%." };
  }
  return { ok: true, value: bps };
}

// ---- Arithmetic ------------------------------------------------------------

/**
 * Labor amount for one line: hours x rate, ROUNDED PER LINE.
 *
 * Rounding here rather than at the subtotal is deliberate. This number is what
 * prints in the Amount column, and the subtotal is the sum of these printed
 * integers, so a client can add the column by hand and land on our number. A
 * subtotal computed as `total hours x rate` would disagree with the printed
 * column the moment a rate produces a fractional cent (e.g. $208.33/hr).
 */
export function multiplyHoursByRate(
  hoursHundredths: number,
  rateCents: number,
): number {
  if (!Number.isInteger(hoursHundredths)) {
    throw new Error(`Hours must be integer hundredths, got: ${hoursHundredths}`);
  }
  assertSafeCents(rateCents);
  return assertSafeCents(
    divRoundHalfAwayFromZero(
      BigInt(hoursHundredths) * BigInt(rateCents),
      HUNDRED,
    ),
  );
}

/**
 * Markup on the AGGREGATE markup-eligible base, called exactly once per invoice.
 *
 * Per-line markup then summed drifts from the aggregate by up to n/2 cents and,
 * worse, rounds small expenses to zero: three 3-cent expenses give 1 cent in
 * aggregate but 0 cents per line. The reference invoice does it the aggregate way
 * (one row: 12% on the $2,116.31 subtotal) and that is the only defensible
 * reading of "a 12% markup on reimbursable expenses".
 */
export function applyMarkupBps(baseCents: number, bps: number): number {
  assertSafeCents(baseCents);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new Error(`Markup must be 0-10000 basis points, got: ${bps}`);
  }
  return assertSafeCents(
    divRoundHalfAwayFromZero(BigInt(baseCents) * BigInt(bps), TEN_THOUSAND),
  );
}

/** Exact integer fold. Empty array is 0. */
export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += assertSafeCents(v);
  return assertSafeCents(total);
}

// ---- Formatting (display boundary only) ------------------------------------

function splitCents(cents: number): { negative: boolean; dollars: number; rest: number } {
  const n = assertSafeCents(cents);
  const negative = n < 0;
  const abs = negative ? -n : n;
  const rest = abs % 100;
  // (abs - rest) is exactly divisible by 100 and well inside 2^53, so this
  // division is exact - unlike Math.floor(abs / 100) on an arbitrary value.
  return { negative, dollars: (abs - rest) / 100, rest };
}

function group(dollars: number): string {
  return String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 2409527 -> "$24,095.27" · -2500 -> "-$25.00" · 0 -> "$0.00" */
export function formatCents(cents: number): string {
  const { negative, dollars, rest } = splitCents(cents);
  return `${negative ? "-" : ""}$${group(dollars)}.${String(rest).padStart(2, "0")}`;
}

/**
 * 2409527 -> "24095.27". For CSV, so a spreadsheet reads it as a number rather
 * than as text with a currency symbol and thousands separators in it.
 */
export function formatCentsBare(cents: number): string {
  const { negative, dollars, rest } = splitCents(cents);
  return `${negative ? "-" : ""}${dollars}.${String(rest).padStart(2, "0")}`;
}

/** 825 -> "8.25" · 1100 -> "11" · 50 -> "0.5" · 0 -> "0" */
export function formatHours(hundredths: number): string {
  if (!Number.isInteger(hundredths)) {
    throw new Error(`Hours must be integer hundredths, got: ${hundredths}`);
  }
  const negative = hundredths < 0;
  const abs = negative ? -hundredths : hundredths;
  const rest = abs % 100;
  const whole = (abs - rest) / 100;
  const sign = negative ? "-" : "";
  if (rest === 0) return `${sign}${whole}`;
  if (rest % 10 === 0) return `${sign}${whole}.${rest / 10}`;
  return `${sign}${whole}.${String(rest).padStart(2, "0")}`;
}

/** 1200 -> "12%" · 1250 -> "12.5%" · 1205 -> "12.05%" · 0 -> "0%" */
export function formatBps(bps: number): string {
  if (!Number.isInteger(bps)) {
    throw new Error(`Basis points must be an integer, got: ${bps}`);
  }
  return `${formatHours(bps)}%`;
}
