import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  sniffImageType,
  verifyDeclaredImageType,
} from "@/lib/upload-signature";

/**
 * Guards SEC-001 (REVIEW-NOTE).
 *
 * The declared content type was enum-constrained but never compared to the
 * actual bytes, and those bytes are served back from our own origin using the
 * declared type. These are the spoofing cases that matters: a payload whose
 * declared type is an image and whose body is markup.
 */

// --- Fixtures. Real signatures, constructed rather than checked in as files. --

/** FF D8 FF is shared by every JPEG variant. Padded past the 12-byte minimum. */
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  Buffer.alloc(16, 0x20),
]);

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(16, 0x00),
]);

/** RIFF <4 size bytes> WEBP */
const WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.alloc(16, 0x00),
]);

const HTML = Buffer.from(
  "<html><script>alert(document.cookie)</script></html>",
  "utf8",
);
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  "utf8",
);
const RANDOM = Buffer.from([
  0x1f, 0x8b, 0x08, 0x00, 0x9e, 0x2a, 0x11, 0x00, 0x03, 0xed, 0x5d, 0x6b,
]);
/** "RIFF" without the WEBP form type - this is what an AVI or WAV looks like. */
const RIFF_NOT_WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("AVI ", "ascii"),
  Buffer.alloc(16, 0x00),
]);

const b64 = (b: Buffer) => b.toString("base64");

describe("image signature sniffing", () => {
  it("identifies the three accepted types (positive controls)", () => {
    // Without these, every rejection test below could pass on a function that
    // returns null unconditionally.
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(WEBP)).toBe("image/webp");
  });

  it("refuses markup, unknown binaries and near-misses", () => {
    expect(sniffImageType(HTML)).toBeNull();
    expect(sniffImageType(SVG)).toBeNull();
    expect(sniffImageType(RANDOM)).toBeNull();
    // "RIFF" alone is not enough. Checking only the first four bytes would let
    // an AVI through as a WebP.
    expect(sniffImageType(RIFF_NOT_WEBP)).toBeNull();
  });

  it("fails closed on empty and truncated input", () => {
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
    // A correct PNG signature cut short is still a reject: unreadable is not
    // "probably fine".
    expect(sniffImageType(Buffer.from([0x89, 0x50, 0x4e]))).toBeNull();
  });
});

describe("declared type must match the bytes", () => {
  it("accepts honest uploads", () => {
    expect(verifyDeclaredImageType(b64(JPEG), "image/jpeg")).toEqual({
      ok: true,
      type: "image/jpeg",
    });
    expect(verifyDeclaredImageType(b64(PNG), "image/png").ok).toBe(true);
    expect(verifyDeclaredImageType(b64(WEBP), "image/webp").ok).toBe(true);
  });

  // The spoofing matrix. Each row is a file that passed the zod enum and would
  // previously have been stored and served back with the declared type.
  it.each([
    ["HTML declared as JPEG", HTML, "image/jpeg"],
    ["SVG declared as PNG", SVG, "image/png"],
    ["random bytes declared as WebP", RANDOM, "image/webp"],
    ["AVI declared as WebP", RIFF_NOT_WEBP, "image/webp"],
  ])("rejects %s", (_label, bytes, declared) => {
    const result = verifyDeclaredImageType(b64(bytes as Buffer), declared as string);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unrecognised");
  });

  it("rejects a real image lying about WHICH image it is", () => {
    // Lower severity than markup-as-image, but it still means the stored
    // Content-Type is false, and a false stored fact is worth refusing.
    const result = verifyDeclaredImageType(b64(PNG), "image/jpeg");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("mismatch");
  });

  it("rejects an empty payload", () => {
    expect(verifyDeclaredImageType("", "image/png").ok).toBe(false);
  });
});

describe("the check is wired to every write path", () => {
  /**
   * ⛔ THIS IS THE TEST THAT MATTERS MOST.
   *
   * Everything above proves the function is correct. None of it proves the
   * function is CALLED. This repository has already shipped modules that were
   * present, typechecked, fully tested and completely inert - the jurisdiction
   * gate and the commercial authority module both landed with zero call sites,
   * and the consent chokepoint's only mention outside its own file was a
   * comment. A validator nothing calls validates nothing.
   *
   * So: assert the wiring, at every path that writes image bytes to the
   * database. Add a row here when a new upload path is added.
   */
  const WRITE_PATHS = [
    "lib/actions/media.ts", // site photos - served PUBLICLY by /api/media
    "lib/actions/submit-lead.ts", // lead attachments - UNAUTHENTICATED submitter
    "lib/actions/expenses.ts", // expense receipts
  ];

  it.each(WRITE_PATHS)("%s calls verifyDeclaredImageType", (path) => {
    const source = readFileSync(join(__dirname, "..", path), "utf8")
      // Strip comments before asserting. The comments in these files mention the
      // function by name to explain why it is there, and a guard that passes on
      // its own explanation is the check-that-looks-at-nothing.
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    expect(source, `${path} does not import the check`).toContain(
      "verifyDeclaredImageType",
    );
    // Imported but never invoked is the exact failure being guarded against.
    expect(
      /verifyDeclaredImageType\s*\(/.test(source),
      `${path} imports the check but never calls it`,
    ).toBe(true);
  });

  it("covers every action FILE that inserts image bytes", () => {
    // Guards the LIST above from going stale. If a new action writes to one of
    // the byte-bearing tables, it has to be added here, which is the moment
    // somebody has to think about whether it validates.
    const actionsDir = join(__dirname, "..", "lib", "actions");
    const writers = readdirSync(actionsDir).filter((file) => {
      if (!file.endsWith(".ts")) return false;
      const source = readFileSync(join(actionsDir, file), "utf8");
      return /dataBase64\s*[,:]/.test(source);
    });

    const covered = WRITE_PATHS.map((p) => p.split("/").pop());
    expect(writers.sort()).toEqual(covered.sort());
  });

  it("verifies at EVERY insert site, not once per file", () => {
    /**
     * ⛔ THE FILE-LEVEL CHECK ABOVE IS NOT ENOUGH, AND THIS TEST EXISTS BECAUSE
     * IT ALREADY LET A REAL GAP THROUGH.
     *
     * The first version of this fix guarded `createExpense` and missed
     * `addExpenseReceipt` - a second write path in the SAME FILE, reached by the
     * "attach a receipt to an existing expense" flow. The file contained a call,
     * so the per-file assertion passed while unverified bytes were still being
     * stored. That is the same shape as the jurisdiction gate, where guarding
     * two of three engagement paths left `createTimeEntry` open, and it is the
     * shape this repository keeps producing: matching the module instead of the
     * call sites.
     *
     * Counting is crude but it is the property that actually matters - a new
     * insert has to come with a new check, or this fails and names the gap.
     */
    const actionsDir = join(__dirname, "..", "lib", "actions");
    const strip = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

    for (const file of WRITE_PATHS.map((p) => p.split("/").pop()!)) {
      const source = strip(readFileSync(join(actionsDir, file), "utf8"));

      const inserts =
        source.match(
          /\.insert\(\s*(leadAttachments|expenseReceipts|siteMedia)\s*\)/g,
        ) ?? [];
      const checks = source.match(/verifyDeclaredImageType\s*\(/g) ?? [];

      expect(
        inserts.length,
        `${file}: no byte-table insert found - has a table been renamed?`,
      ).toBeGreaterThan(0);
      expect(
        checks.length,
        `${file}: ${inserts.length} insert site(s) into a byte-bearing table but only ${checks.length} signature check(s)`,
      ).toBeGreaterThanOrEqual(inserts.length);
    }
  });
});
