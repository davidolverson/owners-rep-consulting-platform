import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { jsonLdScript } from "@/lib/json-ld";

/**
 * SEC-004. Stored XSS via ld+json, found and fixed 2026-08-13.
 *
 * `<script type="application/ld+json">` blocks were filled with a raw
 * `JSON.stringify(data)`. `JSON.stringify` does not escape `<` or `>`, and the
 * HTML parser ends a script element at the first literal `</script>` it meets -
 * so any string reaching that serializer could close the block and open a real
 * one. Testimonials are operator-entered at /admin/testimonials and land on the
 * PUBLIC homepage, which made it a stored XSS against every visitor.
 *
 * PROVEN BEFORE THE FIX, against a real headless Chrome on a production build:
 * a testimonial whose quote and author each carried
 * `</script><script>window.__XSS_*__=1</script>` set BOTH globals to true.
 *
 * Two kinds of assertion here, and both are needed:
 *   - the serializer neutralises the payload AND preserves the data (a
 *     serializer that just deleted the characters would pass the first half
 *     and silently corrupt every page's structured data);
 *   - no file has gone back to the raw pattern, because the fix is only worth
 *     anything at every call site, not at the one that was found.
 */

const ROOTS = ["app", "components", "lib"];

const BREAKOUT = "</script><script>window.__XSS__=1</script>";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(full)) out.push(full);
  }
  return out;
}

function codeOf(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("ld+json cannot break out of its script element", () => {
  it("neutralises a script-breakout payload", () => {
    const out = jsonLdScript({ review: BREAKOUT });
    expect(out).not.toContain("</script");
    expect(out).not.toContain("<");
    expect(out).not.toContain(">");
    expect(out).toContain("\\u003c");
  });

  it("still parses back to the identical object", () => {
    // The half that stops the "fix" from being data corruption. Google has to
    // read exactly what we meant; escaping is not allowed to change meaning.
    const data = {
      quote: BREAKOUT,
      author: "A&B <Partners>",
      nested: { list: ["<a>", "&amp;", "plain"] },
      rating: 5,
    };
    expect(JSON.parse(jsonLdScript(data))).toEqual(data);
  });

  it("escapes the invisible JavaScript line terminators too", () => {
    // U+2028/U+2029 are legal unescaped inside a JSON string but terminate a
    // line for a JavaScript parser.
    const withSeps = `a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c`;
    const out = jsonLdScript({ s: withSeps });
    expect(out).toContain("\\u2028");
    expect(out).toContain("\\u2029");
    expect(JSON.parse(out).s).toBe(withSeps);
  });

  it("leaves ordinary content untouched", () => {
    // Control: if escaping fired on everything, the assertions above would pass
    // for a serializer that mangles all output.
    expect(jsonLdScript({ a: "plain text", n: 3 })).toBe(
      '{"a":"plain text","n":3}',
    );
  });

  it("no file fills an ld+json block with a raw JSON.stringify", () => {
    const files = ROOTS.flatMap((r) => walk(join(process.cwd(), r)));
    expect(files.length).toBeGreaterThan(40);

    const offenders = files
      .filter((f) =>
        /dangerouslySetInnerHTML=\{\{\s*__html:\s*JSON\.stringify/.test(
          codeOf(f),
        ),
      )
      .map((f) => f.slice(process.cwd().length + 1).replace(/\\/g, "/"));

    expect(
      offenders,
      "use jsonLdScript() from @/lib/json-ld - a raw JSON.stringify here is a stored XSS",
    ).toEqual([]);
  });

  it("every ld+json emitter routes through the serializer", () => {
    // Stronger than banning the old pattern: catches a NEW emitter that invents
    // a third way of building the string.
    const files = ROOTS.flatMap((r) => walk(join(process.cwd(), r)));
    const emitters = files.filter((f) =>
      /type="application\/ld\+json"/.test(codeOf(f)),
    );
    expect(emitters.length, "no ld+json emitters found - walk is broken").toBeGreaterThan(
      0,
    );
    for (const f of emitters) {
      expect(
        codeOf(f),
        `${f} emits ld+json without jsonLdScript()`,
      ).toContain("jsonLdScript");
    }
  });
});
