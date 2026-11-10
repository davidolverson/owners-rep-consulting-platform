import { describe, expect, it } from "vitest";

import { csvCell, toCsv } from "@/lib/invoicing/csv";
import { formatCentsBare, formatHours, sumCents } from "@/lib/invoicing/money";

/**
 * The export exists so an accountant can add the Amount column by hand and land
 * on the file's own TOTAL row. Anything that makes a cell import as TEXT breaks
 * exactly that, and breaks it silently.
 */
describe("csvCell", () => {
  it("quotes everything and doubles embedded quotes", () => {
    expect(csvCell("plain")).toBe('"plain"');
    expect(csvCell('He said "no"')).toBe('"He said ""no"""');
    expect(csvCell("has, comma")).toBe('"has, comma"');
    expect(csvCell("")).toBe('""');
  });

  it("guards client-supplied text that a spreadsheet would run as a formula", () => {
    expect(csvCell("=1+1")).toBe(`"'=1+1"`);
    expect(csvCell("+SUM(A1:A9)")).toBe(`"'+SUM(A1:A9)"`);
    expect(csvCell("@import")).toBe(`"'@import"`);
    expect(csvCell("-1+A1")).toBe(`"'-1+A1"`);
    expect(csvCell("=cmd|'/c calc'!A1")).toBe(`"'=cmd|'/c calc'!A1"`);
  });

  /**
   * Regression: the guard fired on the leading "-" of every negative amount, so
   * a -$500.00 discount exported as the text "'-500.00". Excel and Sheets leave
   * text out of SUM, so the Amount column added up to 500.00 more than the
   * TOTAL row on the same file.
   */
  it("leaves a negative money amount as a number", () => {
    expect(csvCell(formatCentsBare(-25000))).toBe('"-250.00"');
    expect(csvCell(formatCentsBare(-1))).toBe('"-0.01"');
    expect(csvCell(formatCentsBare(-2409527))).toBe('"-24095.27"');
    expect(csvCell(formatCentsBare(165000))).toBe('"1650.00"');
    expect(csvCell(formatHours(825))).toBe('"8.25"');
  });

  it("keeps a discounted invoice's Amount column summing to its TOTAL row", () => {
    // One labor line, one discount line, and the trailing total row the export
    // writes. Parsed back the way a spreadsheet would parse it.
    const amounts = [165000, -50000];
    const total = sumCents(amounts);
    const rows = [
      ["line_no", "amount"],
      ...amounts.map((cents, i) => [String(i + 1), formatCentsBare(cents)]),
      ["TOTAL", formatCentsBare(total)],
    ];

    const lines = toCsv(rows).split("\r\n");
    const parsed = lines.slice(1, -1).map((line) => {
      const cell = line.split(",")[1]!.slice(1, -1);
      // A leading apostrophe means the spreadsheet reads text, and Number()
      // returning NaN here is exactly the reconciliation failure.
      return Number(cell);
    });

    expect(parsed.some(Number.isNaN)).toBe(false);
    const columnSum = Math.round(parsed.reduce((a, b) => a + b, 0) * 100);
    expect(columnSum).toBe(total);
    expect(lines.at(-1)).toBe('"TOTAL","1150.00"');
  });
});

describe("toCsv", () => {
  it("uses CRLF between rows", () => {
    expect(toCsv([["a"], ["b"]])).toBe('"a"\r\n"b"');
  });
});
