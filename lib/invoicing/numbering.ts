import { sql } from "drizzle-orm";

import { INVOICE_PREFIX } from "./settings";

/**
 * Invoice number allocation. The single call site for `nextval`.
 *
 * CONCURRENCY
 * `nextval` is explicitly non-transactional and serializes on a row lock on the
 * sequence object, so two concurrent issue transactions receive distinct values
 * at any isolation level and neither blocks the other. `select max(number) + 1`
 * is a read-modify-write that two REPEATABLE READ transactions both pass,
 * producing a duplicate invoice number - the worst possible bug in a billing
 * system. The price of the sequence is GAPS when an issue transaction aborts.
 * That is expected and correct: a gapped-but-unique series is fine for a US
 * contractor and strictly better than a collision. The UNIQUE constraints on
 * `invoices.number` and `invoices.number_seq` are the loud backstop if a legacy
 * import ever collides.
 *
 * TWO postgres-js LANDMINES, both handled by extractSequenceValue:
 *   1. postgres-js returns the RowList array DIRECTLY from db.execute. There is
 *      no `.rows` property - that is node-postgres. Indexing `[0]` on the
 *      result is correct here, and code copied from a pg codebase will read
 *      `undefined`.
 *   2. Postgres returns bigint as a STRING. `Number()` is mandatory, not
 *      cosmetic, and the safe-integer guard is what turns a surprise into an
 *      error instead of a NaN invoice number.
 */

export type AllocatedInvoiceNumber = {
  /** The raw nextval. The ONLY safe sort and lookup key. */
  numberSeq: number;
  /** The printed string, e.g. "AA-1001". */
  number: string;
};

/**
 * Minimal structural type for a Drizzle transaction handle. Taking the handle
 * rather than importing `db` means this can only run inside a transaction, and
 * means the extraction logic is unit-testable with a fake.
 */
export type RawExecutor = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

/**
 * Zero-padded to four so the printed number stays visually even to 9999 and
 * then grows naturally. Sorting always uses `numberSeq`, never this string:
 * "AA-999" > "AA-1000" lexicographically, which is exactly the trap.
 */
export function formatInvoiceNumber(seq: number): string {
  if (!Number.isSafeInteger(seq) || seq < 1) {
    throw new Error(`Invoice sequence must be a positive integer, got: ${seq}`);
  }
  return `${INVOICE_PREFIX}-${String(seq).padStart(4, "0")}`;
}

/** Parses "AA-1001" back to 1001. Returns null for anything else. */
export function parseInvoiceNumber(value: string): number | null {
  const match = new RegExp(`^${INVOICE_PREFIX}-(\\d+)$`).exec(value.trim());
  if (!match) return null;
  const seq = Number(match[1]);
  return Number.isSafeInteger(seq) && seq > 0 ? seq : null;
}

/**
 * Pulls the sequence value out of whatever shape the driver returned.
 * Exported so the string-bigint and array-vs-rows handling is testable without
 * a database.
 */
export function extractSequenceValue(raw: unknown): number {
  const rows: unknown = Array.isArray(raw)
    ? raw
    : typeof raw === "object" && raw !== null && "rows" in raw
      ? (raw as { rows: unknown }).rows
      : undefined;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("nextval('invoice_number_seq') returned no rows");
  }
  const first: unknown = rows[0];
  if (typeof first !== "object" || first === null || !("n" in first)) {
    throw new Error("nextval('invoice_number_seq') returned an unexpected row shape");
  }
  const value: unknown = (first as { n: unknown }).n;
  const seq =
    typeof value === "number"
      ? value
      : typeof value === "string" || typeof value === "bigint"
        ? Number(value)
        : Number.NaN;
  if (!Number.isSafeInteger(seq) || seq < 1) {
    throw new Error(
      `nextval('invoice_number_seq') returned an unusable value: ${String(value)}`,
    );
  }
  return seq;
}

/** Call this ONLY inside the issue transaction. */
export async function allocateInvoiceNumber(
  tx: RawExecutor,
): Promise<AllocatedInvoiceNumber> {
  const raw = await tx.execute(sql`select nextval('invoice_number_seq') as n`);
  const numberSeq = extractSequenceValue(raw);
  return { numberSeq, number: formatInvoiceNumber(numberSeq) };
}
