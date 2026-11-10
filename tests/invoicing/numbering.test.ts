import { describe, expect, it, vi } from "vitest";

import {
  allocateInvoiceNumber,
  extractSequenceValue,
  formatInvoiceNumber,
  parseInvoiceNumber,
  type RawExecutor,
} from "@/lib/invoicing/numbering";

describe("formatInvoiceNumber", () => {
  it("zero-pads to four and then grows naturally", () => {
    expect(formatInvoiceNumber(1)).toBe("AA-0001");
    expect(formatInvoiceNumber(1001)).toBe("AA-1001");
    expect(formatInvoiceNumber(9999)).toBe("AA-9999");
    expect(formatInvoiceNumber(10_000)).toBe("AA-10000");
  });

  it("rejects zero, negatives and non-integers", () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => formatInvoiceNumber(bad), String(bad)).toThrow();
    }
  });

  it("documents WHY number_seq is the sort key and the string never is", () => {
    // The trap this design avoids: lexicographic order disagrees with the
    // sequence at every power of ten.
    const a = formatInvoiceNumber(9999);
    const b = formatInvoiceNumber(10_000);
    expect(a > b).toBe(true); // "AA-9999" > "AA-10000" as strings
    expect(9999 < 10_000).toBe(true); // but 9999 comes first
  });

  it("round-trips through parseInvoiceNumber", () => {
    for (const seq of [1, 1001, 9999, 123_456]) {
      expect(parseInvoiceNumber(formatInvoiceNumber(seq))).toBe(seq);
    }
    expect(parseInvoiceNumber("  AA-1001  ")).toBe(1001);
    expect(parseInvoiceNumber("XX-1001")).toBeNull();
    expect(parseInvoiceNumber("AA-abc")).toBeNull();
    expect(parseInvoiceNumber("1001")).toBeNull();
    expect(parseInvoiceNumber("AA-0000")).toBeNull();
  });
});

describe("extractSequenceValue", () => {
  it("reads the postgres-js shape: the RowList array IS the result", () => {
    // postgres-js has no .rows property - that is node-postgres. Code copied
    // from a pg codebase reads undefined here.
    expect(extractSequenceValue([{ n: "1001" }])).toBe(1001);
  });

  it("also tolerates the node-postgres { rows: [...] } shape", () => {
    expect(extractSequenceValue({ rows: [{ n: "1002" }] })).toBe(1002);
  });

  it("converts the STRING Postgres returns for a bigint", () => {
    // This is why Number() is mandatory rather than cosmetic.
    expect(extractSequenceValue([{ n: "9007199254740" }])).toBe(9_007_199_254_740);
    expect(typeof extractSequenceValue([{ n: "1001" }])).toBe("number");
  });

  it("accepts a native number or bigint too", () => {
    expect(extractSequenceValue([{ n: 1001 }])).toBe(1001);
    expect(extractSequenceValue([{ n: BigInt(1001) }])).toBe(1001);
  });

  it("throws loudly rather than producing a NaN invoice number", () => {
    expect(() => extractSequenceValue([])).toThrow(/no rows/);
    expect(() => extractSequenceValue(null)).toThrow(/no rows/);
    expect(() => extractSequenceValue([{ wrong: "1" }])).toThrow(/unexpected row shape/);
    expect(() => extractSequenceValue([{ n: "not-a-number" }])).toThrow(/unusable/);
    expect(() => extractSequenceValue([{ n: "0" }])).toThrow(/unusable/);
    expect(() => extractSequenceValue([{ n: null }])).toThrow(/unusable/);
    expect(() => extractSequenceValue([{ n: "1.5" }])).toThrow(/unusable/);
  });
});

describe("allocateInvoiceNumber", () => {
  function fakeTx(values: string[]): RawExecutor & { calls: number } {
    let i = 0;
    return {
      calls: 0,
      execute: vi.fn(async () => {
        const value = values[i++];
        return [{ n: value }];
      }),
    };
  }

  it("issues nextval once and formats the result", async () => {
    const tx = fakeTx(["1001"]);
    const allocated = await allocateInvoiceNumber(tx);
    expect(allocated).toEqual({ numberSeq: 1001, number: "AA-1001" });
    expect(tx.execute).toHaveBeenCalledTimes(1);
  });

  it("never returns the same number twice - the sequence, not MAX+1, is the source", async () => {
    // The behavioural difference that matters: two concurrent issues each get
    // their own nextval. A `select max(number)+1` would hand both the same value.
    const tx = fakeTx(["1001", "1002"]);
    const [a, b] = await Promise.all([
      allocateInvoiceNumber(tx),
      allocateInvoiceNumber(tx),
    ]);
    expect(a.numberSeq).not.toBe(b.numberSeq);
    expect(new Set([a.number, b.number]).size).toBe(2);
  });

  it("tolerates GAPS, which is what an aborted issue transaction leaves behind", async () => {
    // nextval is non-transactional: a rolled-back issue burns its number. A
    // gapped-but-unique series is correct and must not be "fixed" by MAX+1.
    const tx = fakeTx(["1001", "1004"]);
    const first = await allocateInvoiceNumber(tx);
    const second = await allocateInvoiceNumber(tx);
    expect(first.number).toBe("AA-1001");
    expect(second.number).toBe("AA-1004");
  });

  it("propagates a bad sequence value as an error, not as a broken invoice", async () => {
    const tx: RawExecutor = { execute: async () => [{ n: "0" }] };
    await expect(allocateInvoiceNumber(tx)).rejects.toThrow(/unusable/);
  });
});
