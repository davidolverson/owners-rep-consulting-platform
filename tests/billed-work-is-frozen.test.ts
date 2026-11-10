import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Work that is already on an invoice cannot be edited or deleted.
 *
 * Both action files SAID so, and neither ENFORCED it at the moment of the
 * write. `billedOnInvoiceNumber()` runs on its own round trip and then the
 * UPDATE / DELETE carried only `id = ?`, so a `buildInvoiceFromUnbilled`
 * committing in between meant the write landed on billed work. The invoice
 * itself survives — line items snapshot their amounts, and
 * `source_time_entry_id` / `source_expense_id` are ON DELETE SET NULL — but the
 * source record then disagrees with a document the client has been sent, and
 * because the row is flagged billed the difference can never be invoiced.
 *
 * The remedy is the predicate: re-assert `invoice_id IS NULL` in the WHERE, so
 * the check is true when it matters rather than when it was read. This asserts
 * the invariant on every such write, because the realistic regression is
 * somebody adding a sixth edit path and copying the old shape.
 */

const FILES = ["lib/actions/time-entries.ts", "lib/actions/expenses.ts"];

/** `.update(x)` / `.delete(x)` through to the end of its `.where(...)` call. */
function writeStatements(text: string, table: string) {
  const out: { kind: string; where: string }[] = [];
  const re = new RegExp(`\\.(update|delete)\\(${table}\\)`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const whereAt = text.indexOf(".where(", m.index);
    if (whereAt === -1) continue;
    let depth = 0;
    let i = whereAt + ".where".length;
    const from = i;
    do {
      if (text[i] === "(") depth++;
      else if (text[i] === ")") depth--;
      i++;
    } while (i < text.length && depth > 0);
    out.push({ kind: m[1]!, where: text.slice(from, i) });
  }
  return out;
}

describe("billed work is frozen by the query, not by a stale read", () => {
  for (const rel of FILES) {
    const table = rel.includes("time-entries") ? "timeEntries" : "expenses";
    const source = readFileSync(join(process.cwd(), rel), "utf8");
    const writes = writeStatements(source, table);

    it(`${rel}: found the writes to check`, () => {
      // Guards the guard: a rename would empty this and pass vacuously.
      expect(writes.length).toBeGreaterThanOrEqual(2);
    });

    it(`${rel}: every edit and delete re-asserts invoice_id IS NULL`, () => {
      const offenders = writes.filter(
        (w) => !new RegExp(`isNull\\(${table}\\.invoiceId\\)`).test(w.where),
      );
      expect(
        offenders.map((o) => `${o.kind}: ${o.where.replace(/\s+/g, " ").slice(0, 80)}`),
        "a write to billed-able work that does not re-check the invoice link",
      ).toEqual([]);
    });

    it(`${rel}: a lost race tells the operator the invoice it landed on`, () => {
      // "Couldn't update that entry" would send them round the same loop. The
      // message has to name the invoice, which means re-reading after the
      // no-op write rather than guessing.
      expect(source).toMatch(/while you were (editing|looking at) it/);
    });
  }
});
