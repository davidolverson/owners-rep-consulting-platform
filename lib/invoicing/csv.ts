/**
 * CSV emission for the invoice line export.
 *
 * Lives in lib/ rather than beside the route handler for one reason: a Next.js
 * route module may only export the HTTP verbs and the segment config, so a
 * helper defined there cannot be unit-tested, and this helper is exactly the
 * kind that fails silently.
 *
 * TWO RULES THAT PULL IN OPPOSITE DIRECTIONS
 *
 * 1. FORMULA INJECTION. A cell starting with =, +, -, @, TAB or CR is executed
 *    as a formula by Excel and Google Sheets. Vendor names and expense
 *    descriptions are client-supplied text that lands in this file, so those
 *    cells get a leading apostrophe and become inert text.
 *
 * 2. NEGATIVE MONEY MUST STAY A NUMBER. Discount lines are required to be
 *    negative (lib/validators/invoice.ts), expenses may be negative (a vendor
 *    refund), and a bounced check is a negative payment. Guarding "-500.00"
 *    turns it into the TEXT "'-500.00", which a spreadsheet excludes from SUM -
 *    so the Amount column adds up to more than the file's own TOTAL row, which
 *    is the one thing that trailing total row exists to let an accountant check.
 *
 * The resolution: a cell that is ALREADY a plain number is left alone. "-500.00"
 * is not a formula under any spreadsheet's parser, while "-1+A1" is - and that
 * still fails the numeric test and still gets guarded.
 */

/** A bare decimal, optionally negative: exactly what formatCentsBare emits. */
const PLAIN_NUMBER = /^-?\d+(?:\.\d{1,2})?$/;

/** Leading characters a spreadsheet treats as the start of a formula. */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

export function csvCell(value: string): string {
  const guarded =
    !PLAIN_NUMBER.test(value) && FORMULA_LEAD.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/** CRLF line endings, because Excel on Windows is the reader that matters. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
