import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Helper text and error text must reach a screen reader, or they are
 * decoration.
 *
 * WHAT THIS FILE CAN AND CANNOT PROVE
 * It reads source. Source is exactly what lied once already: `aria-describedby`
 * was passed to `<PhoneConsent>`, which never forwarded it, and a text scan
 * found it and reported success. So this file proves the *wiring invariant*
 * across many files cheaply, and `tests/describedby-contract.test.ts` renders
 * the wrapper components for real and proves the attribute lands on the native
 * control. Neither is sufficient alone. A source scan cannot see through a
 * component boundary, and a render test does not scale to every call site.
 *
 * The invariants, each of which is easy to break and hard to notice:
 *
 *   1. Every helper id is referenced by some control.
 *   2. Every error id is referenced by some control.
 *   3. A bare helper is a documented exception with a real reason, not a
 *      marker somebody pasted to silence the test.
 *   4. Where a field has both a helper and an error element, both ids reach the
 *      control, and the field reports itself invalid.
 */

const EXCEPTION_MARKER = "Intentionally unassociated";
/** Enough words after the marker that "because reasons" is not enough. */
const MIN_REASON_CHARS = 40;

function collect(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collect(full, acc);
    else if (entry.endsWith(".tsx")) acc.push(full);
  }
  return acc;
}

const files = collect(join(process.cwd(), "components"))
  .map((path) => ({ path, source: readFileSync(path, "utf8") }))
  .filter(({ source }) => source.includes("<FormNote") || source.includes("<FieldError"));

/** Does any control in this file point at `id`? */
function referenced(source: string, id: string): boolean {
  return new RegExp(
    `(aria-describedby|describedById)=(\\{[^}]*|["\`])[^"\`}]*\\b${id}\\b`,
  ).test(source);
}

describe("helper and error text is programmatically associated", () => {
  it("found the forms to check", () => {
    // Guards the guard: a rename or a broken glob would make everything below
    // pass vacuously against an empty list.
    expect(files.length).toBeGreaterThanOrEqual(9);
  });

  it.each(files)("$path: every helper id is referenced", ({ source }) => {
    const declared = [...source.matchAll(/<FormNote\s+id="([^"]+)"/g)].map((m) => m[1]!);
    const orphaned = declared.filter((id) => !referenced(source, id));
    expect(orphaned, "helper ids nothing points at").toEqual([]);
  });

  it.each(files)("$path: every error id is referenced", ({ source }) => {
    const declared = [...source.matchAll(/<FieldError\s+id="([^"]+)"/g)].map((m) => m[1]!);
    const orphaned = declared.filter((id) => !referenced(source, id));
    expect(orphaned, "error ids nothing points at").toEqual([]);
  });

  it.each(files)("$path: bare FormNotes carry a reason, not just a marker", ({ source }) => {
    const lines = source.split("\n");
    const bad: string[] = [];
    lines.forEach((line, index) => {
      if (!/<FormNote>/.test(line)) return;
      const preceding = lines.slice(Math.max(0, index - 8), index).join("\n");
      const at = preceding.indexOf(EXCEPTION_MARKER);
      if (at === -1) {
        bad.push(`line ${index + 1}: no "${EXCEPTION_MARKER}" comment`);
        return;
      }
      const reason = preceding
        .slice(at + EXCEPTION_MARKER.length)
        .replace(/[*/{}\s]+/g, " ")
        .trim();
      if (reason.length < MIN_REASON_CHARS) {
        bad.push(`line ${index + 1}: marker present but reason is ${reason.length} chars`);
      }
    });
    expect(bad, "an exception has to say why, or the marker becomes an escape hatch").toEqual([]);
  });


  it.each(files)("$path: no FieldError is left unassociated", ({ source }) => {
    // The counterpart to the bare-FormNote rule. An error with no id announces
    // once via role="alert" and is then unreachable: tab back to fix the field
    // and there is nothing to tell you what was wrong. Every FieldError must
    // either carry an id a control names, or be a documented exception.
    const lines = source.split("\n");
    const bad: string[] = [];
    lines.forEach((line, index) => {
      if (!/<FieldError\s+messages=/.test(line)) return;
      const preceding = lines.slice(Math.max(0, index - 8), index).join("\n");
      if (!preceding.includes(EXCEPTION_MARKER)) bad.push(`line ${index + 1}`);
    });
    expect(bad, "FieldError without an id and without a documented reason").toEqual([]);
  });

  it.each(files)("$path: a field with helper AND error names both, and reports invalid", ({ source }) => {
    // Every control that names an error id should also name the matching helper
    // id when that helper exists, and should set aria-invalid. Dropping either
    // half is the realistic regression: the error announces once via role=alert
    // and is then unreachable when the user tabs back to fix it.
    const errorIds = [...source.matchAll(/<FieldError\s+id="([^"]+)-error"/g)].map((m) => m[1]!);
    const problems: string[] = [];
    for (const field of errorIds) {
      const helperExists = new RegExp(`<FormNote\\s+id="${field}-note"`).test(source);
      if (helperExists && !referenced(source, `${field}-note`)) {
        problems.push(`${field}: helper exists but is not named`);
      }
      const describedByCall = new RegExp(
        `describedBy\\([^)]*${field}-error`,
        "s",
      ).test(source);
      if (!describedByCall) problems.push(`${field}: error id not in a describedBy() call`);
      if (!new RegExp(`aria-invalid=\\{[^}]*\\}`).test(source)) {
        problems.push(`${field}: no aria-invalid anywhere in file`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("components that take a described-by id actually forward it", () => {
  /**
   * These stay as a cheap source-level tripwire. The real proof that the
   * attribute reaches the native control is in
   * tests/describedby-contract.test.ts, which renders the component.
   */
  it("PhoneConsent declares and forwards describedById", () => {
    const source = readFileSync(
      join(process.cwd(), "components", "leads", "phone-consent.tsx"),
      "utf8",
    );
    expect(source).toMatch(/describedById\?:\s*string/);
    expect(source).toMatch(/aria-describedby=\{describedById\}/);
  });

  it("no form passes a bare aria-describedby to PhoneConsent", () => {
    for (const { path, source } of files) {
      for (const [usage] of source.matchAll(/<PhoneConsent[\s\S]{0,400}?\/>/g)) {
        expect(
          usage,
          `${path} passes aria-describedby to PhoneConsent, which ignores it`,
        ).not.toMatch(/aria-describedby=/);
      }
    }
  });

  /**
   * The one that was actually missing.
   *
   * Making the prop exist and forwarding it correctly proves nothing if a form
   * never passes it. The public inquiry form rendered the consent checkbox with
   * visible helper text directly underneath and no association at all, on the
   * highest-traffic form on the site, while every admin form was already fixed.
   * A rule about `<FormNote>` could not see it, because that form writes its
   * helper as a plain `<p>`.
   */
  it.each(
    collect(join(process.cwd(), "components"))
      .map((path) => ({ path, source: readFileSync(path, "utf8") }))
      .filter(({ source }) => /<PhoneConsent[\s>]/.test(source)),
  )("$path: every PhoneConsent is given the id of its helper text", ({ source }) => {
    const lines = source.split("\n");
    const bad: string[] = [];
    lines.forEach((line, index) => {
      if (!/<PhoneConsent[\s>]/.test(line)) return;
      const usage = lines.slice(index, index + 12).join("\n");
      if (/describedById=/.test(usage.split("/>")[0] ?? usage)) return;
      // A consent control whose own label carries the whole disclosure has
      // nothing to point at. That is allowed, and has to say so.
      const preceding = lines.slice(Math.max(0, index - 8), index).join("\n");
      const at = preceding.indexOf(EXCEPTION_MARKER);
      if (at === -1) {
        bad.push(`line ${index + 1}: no describedById and no "${EXCEPTION_MARKER}" comment`);
        return;
      }
      const reason = preceding.slice(at + EXCEPTION_MARKER.length).replace(/[*/{}\s]+/g, " ").trim();
      if (reason.length < MIN_REASON_CHARS) {
        bad.push(`line ${index + 1}: marker present but reason is ${reason.length} chars`);
      }
    });
    expect(bad, "a consent control with no description reaching it").toEqual([]);
  });

  /**
   * The blind spot a mutation found.
   *
   * The rules above key on `<FieldError messages=`, the shared admin component.
   * The two public forms render their own local `FieldErrorText message=`
   * instead, so removing a `fieldId` from the booking form left five errors
   * announced once by role="alert" and unreachable afterwards, and every guard
   * stayed green. A rule that only knows one spelling of "error text" is a rule
   * about that component, not about the invariant.
   */
  it.each(
    collect(join(process.cwd(), "components"))
      .map((path) => ({ path, source: readFileSync(path, "utf8") }))
      .filter(({ source }) => /<FieldErrorText\s/.test(source)),
  )("$path: every local FieldErrorText names the field it belongs to", ({ source }) => {
    const lines = source.split("\n");
    const bad: string[] = [];
    lines.forEach((line, index) => {
      if (!/<FieldErrorText\s/.test(line)) return;
      const usage = lines.slice(index, index + 6).join("\n").split("/>")[0] ?? line;
      if (/fieldId=/.test(usage)) return;
      const preceding = lines.slice(Math.max(0, index - 8), index).join("\n");
      if (!preceding.includes(EXCEPTION_MARKER)) {
        bad.push(`line ${index + 1}: error text with no fieldId and no documented reason`);
      }
    });
    expect(bad, "an error nothing can point at once it has been announced").toEqual([]);
  });

  it("helper ids named by a PhoneConsent actually exist in the same file", () => {
    for (const { path, source } of collect(join(process.cwd(), "components"))
      .map((p) => ({ path: p, source: readFileSync(p, "utf8") }))
      .filter(({ source }) => /<PhoneConsent[\s>]/.test(source))) {
      for (const [usage] of source.matchAll(/<PhoneConsent[\s\S]{0,600}?\/>/g)) {
        const named = /describedById=(?:\{)?["'`]?([A-Za-z0-9_-]+)/.exec(usage)?.[1];
        if (!named) continue;
        expect(
          new RegExp(`id=(\\{)?["'\`]${named}["'\`]`).test(source),
          `${path}: PhoneConsent names "${named}" but nothing carries that id`,
        ).toBe(true);
      }
    }
  });
});
