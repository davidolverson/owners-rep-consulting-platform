import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The print stylesheet is the whole PDF pipeline on this project (no PDF
 * library is permitted, and none is needed), and one of its declarations is a
 * SECURITY control rather than a layout one.
 *
 * Regression: `@page { margin: 0.5in }` left a margin box for Chrome, Edge and
 * Firefox to draw their "Headers and footers" into - an option that is ON by
 * default and whose footer is the full page URL. The client's invoice lives at
 * /i/<43-char bearer token> and the emailed copy tells them to print or save a
 * PDF from it, so every page of that file carried a live, non-expiring
 * credential to the invoice. They then forward it to a bookkeeper or upload it
 * to a lender's portal, and neither Alex nor the app has any signal that the
 * link escaped.
 */
const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");

function printBlock(): string {
  const start = css.indexOf("@media print");
  expect(start, "the @media print block has gone missing").toBeGreaterThan(-1);
  return css.slice(start);
}

describe("print stylesheet", () => {
  it("gives the browser no margin box to stamp the page URL into", () => {
    const page = /@page\s*\{([^}]*)\}/.exec(printBlock());
    expect(page, "no @page rule inside @media print").not.toBeNull();
    const margin = /margin:\s*([^;]+);/.exec(page![1]!);
    expect(margin, "@page has no margin declaration").not.toBeNull();
    expect(margin![1]!.trim()).toBe("0");
  });

  it("still prints letter size", () => {
    expect(/@page\s*\{[^}]*size:\s*letter/.test(printBlock())).toBe(true);
  });

  it("moves the half-inch gutter onto the sheet, so the document keeps margins", () => {
    const sheet = /\.invoice-sheet\s*\{([^}]*)\}/.exec(printBlock());
    expect(sheet, "no .invoice-sheet rule inside @media print").not.toBeNull();
    expect(sheet![1]!).toMatch(/padding:\s*0\.5in\s*!important/);
  });

  it("keeps suppressing the UA's (https://...) expansion after links", () => {
    // The other half of "the token never prints": a[href]::after would render
    // the pay link's opaque token inline.
    expect(printBlock()).toMatch(/a\[href\]::after\s*\{\s*content:\s*""/);
  });
});
