import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * A source-level check, deliberately, because the thing that broke here is not
 * behaviour inside a function: it is a page that exists and that nothing on the
 * site links to.
 *
 * Regression: /admin/invoices/[id]/print shipped with no href anywhere in app,
 * components or lib. /admin/help told Alex to "open the invoice and hit
 * Print", so following the documented instruction printed the ADMIN SCREEN -
 * cards, buttons, and the private internal-notes block - instead of the invoice
 * document. On a draft there was no other way to see the document at all, which
 * is the entire point of the preview page and its PREVIEW / NOT ISSUED banner.
 */
function read(...segments: string[]): string {
  return readFileSync(join(process.cwd(), ...segments), "utf8");
}

describe("the printable invoice is reachable", () => {
  const detail = read("app", "admin", "(protected)", "invoices", "[id]", "page.tsx");

  it("links to the print route from the invoice detail header", () => {
    expect(detail).toMatch(/\/admin\/invoices\/\$\{id\}\/print/);
  });

  it("labels it the way /admin/help tells Alex to look for it", () => {
    expect(detail).toContain("Preview / print");
    const help = read("app", "admin", "(protected)", "help", "page.tsx");
    expect(help).toMatch(/Preview \/ print|<strong>Print<\/strong>/);
  });

  it("still keeps the print page itself force-dynamic", () => {
    // It reads the database, and DATABASE_URL is unreachable during the Docker
    // build, so a prerendered copy would bake in "invoice not found".
    const print = read(
      "app",
      "admin",
      "(protected)",
      "invoices",
      "[id]",
      "print",
      "page.tsx",
    );
    expect(print).toContain('export const dynamic = "force-dynamic"');
  });
});
