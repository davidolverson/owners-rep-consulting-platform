import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { canTransition } from "@/lib/invoicing/status";

const source = readFileSync(
  join(process.cwd(), "lib/actions/invoices.ts"),
  "utf8",
);

/**
 * FIN-B-003. The freeze door has to be on EVERY door, including the exit.
 *
 * FIN-B-001 closed the payment/void race and FIN-B-002 closed the draft-edit
 * races, both by taking a row lock inside the transaction and re-reading the
 * status there. `deleteDraftInvoice` was left out of both: it read `status` on a
 * separate round trip and then ran `DELETE FROM invoices WHERE id = ?` with no
 * status predicate and no lock.
 *
 * That is the worst version of the family, not the mildest. Issuing consumes
 * `invoice_number_seq`, and a sequence does not roll back — so an invoice
 * deleted after it was issued leaves a permanent hole in the one artifact whose
 * value is an unbroken sequence, and hands its time entries and expenses back to
 * the unbilled pool to be billed a second time against a document the client may
 * already have received.
 *
 * This asserts the invariant rather than the wording: every transaction that
 * mutates invoice structure opens by taking the lock.
 */

/** Split the file into `db.transaction(async (tx) => { ... })` bodies. */
function transactionBodies(text: string): { start: number; body: string }[] {
  const out: { start: number; body: string }[] = [];
  const opener = /db\.transaction\(async \(tx\) => \{/g;
  let m: RegExpExecArray | null;
  while ((m = opener.exec(text))) {
    let depth = 1;
    let i = m.index + m[0].length;
    const from = i;
    while (i < text.length && depth > 0) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") depth--;
      i++;
    }
    out.push({
      start: text.slice(0, m.index).split("\n").length,
      body: text.slice(from, i),
    });
  }
  return out;
}

describe("the invoice freeze door is on every structural write", () => {
  const bodies = transactionBodies(source);

  it("found the transactions to check", () => {
    // Guards the guard: a refactor that renames the callback would empty this
    // list and make every assertion below pass against nothing.
    expect(bodies.length).toBeGreaterThanOrEqual(8);
  });

  it("every transaction that deletes an invoice takes the lock first", () => {
    const offenders = bodies
      .filter(({ body }) => /\.delete\(invoices\)/.test(body))
      .filter(({ body }) => !/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*\s*await assertDraftLocked\(/.test(body));
    expect(
      offenders.map((o) => `line ${o.start}`),
      "an invoice DELETE that is not holding the row lock can remove an issued invoice",
    ).toEqual([]);
  });

  it("every transaction that adds or removes line items takes the lock first", () => {
    /**
     * Scoped to writes that can change what is OWED - inserting or deleting
     * line items - not to every mention of the table.
     *
     * `voidInvoice` deliberately updates `invoiceLineItems` to null
     * `sourceTimeEntryId` / `sourceExpenseId` after releasing the work back to
     * unbilled. That severs a bookkeeping pointer and touches no figure, so it
     * is not a freeze violation and must not be flagged as one, or the rule
     * gets switched off for crying wolf.
     */
    const offenders = bodies
      .filter(({ body }) =>
        /\.insert\(invoiceLineItems\)|\.delete\(invoiceLineItems\)/.test(body),
      )
      .filter(({ body }) => !/assertDraftLocked\(/.test(body));
    expect(
      offenders.map((o) => `line ${o.start}`),
      "line items added or removed without the freeze door",
    ).toEqual([]);
  });

  it("only the money-bearing line-item columns are treated as frozen", () => {
    // Pins the exemption above. If voidInvoice ever starts writing an amount,
    // this fails and the rule above has to widen with it.
    const voidBody = bodies.find(
      ({ body }) => /status: "void"/.test(body) && /invoiceLineItems/.test(body),
    );
    expect(voidBody, "no void transaction found").toBeDefined();
    for (const money of ["amountCents", "unitAmountCents", "quantity"]) {
      expect(
        voidBody!.body,
        `voidInvoice now writes ${money} without holding the lock`,
      ).not.toContain(money);
    }
  });

  it("the delete path re-checks payments under the lock, not before it", () => {
    const del = bodies.find(({ body }) => /\.delete\(invoices\)/.test(body));
    expect(del, "no invoice-delete transaction found").toBeDefined();
    expect(
      del!.body,
      "payments were only checked on the stale pre-transaction read",
    ).toMatch(/invoicePayments/);
  });

  it("a lost race is reported as a freeze, not as a generic failure", () => {
    // Without this the operator sees "Couldn't delete that draft", retries, and
    // the second attempt correctly refuses for a reason they never saw.
    const from = source.indexOf("export async function deleteDraftInvoice");
    const next = source.indexOf("export async function", from + 10);
    const deleteFn = source.slice(from, next === -1 ? source.length : next);
    expect(deleteFn).toMatch(/frozenResult\(err\)/);
  });
});

/**
 * Why voidInvoice is NOT required to hold the lock, recorded so the next reader
 * does not "fix" it or, worse, quietly make it unsafe.
 *
 * It reads status outside its transaction too, but every status reachable from
 * a stale read is a LEGAL source for `void`, so the stale read cannot smuggle an
 * illegal transition through. That safety is a property of the transition table,
 * not of the action — so it is asserted here. If someone makes `paid -> void`
 * illegal, this fails and voidInvoice needs the door.
 */
describe("voidInvoice's stale read is safe only because of the transition table", () => {
  it("every non-draft status can legally reach void", () => {
    for (const from of ["issued", "partially_paid", "paid"] as const) {
      expect(
        canTransition(from, "void"),
        `${from} -> void became illegal; voidInvoice now needs a locked re-read`,
      ).toBe(true);
    }
  });

  it("void is terminal, so a double void cannot change the money", () => {
    expect(canTransition("void", "void")).toBe(false);
    expect(canTransition("void", "paid")).toBe(false);
  });
});
