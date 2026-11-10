import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Input } from "@/components/ui/input";
import { PhoneConsent } from "@/components/leads/phone-consent";
import { Textarea } from "@/components/ui/textarea";

/**
 * Does the description actually reach a native form control?
 *
 * WHY A SOURCE SCAN IS NOT ENOUGH
 * `tests/form-note-association.test.ts` reads JSX text, and text is exactly
 * what lied here. `aria-describedby` was added to `<PhoneConsent>`, which
 * neither declared nor forwarded it. TypeScript does not type-check unknown
 * hyphenated JSX attributes, so it compiled clean, a grep for
 * `aria-describedby` found it, and the attribute reached no element at all. The
 * fix looked done from every angle except the only one that mattered.
 *
 * So these render the components for real and assert on the emitted HTML. A
 * wrapper that swallows the prop fails here no matter how convincing its
 * source looks.
 *
 * `react-dom/server` rather than a DOM library on purpose: it is already a
 * dependency, it runs in the existing `node` test environment, and proving the
 * attribute is present on the emitted native element is the whole question.
 * Effects do not run, which does not matter, because nothing here sets the
 * relationship in an effect.
 *
 * Written with `createElement` rather than JSX so the file stays `.ts` and the
 * existing `tests/**\/*.test.ts` include pattern keeps working.
 */

const NOTE_ID = "the-note-id";

/** Attributes of the first tag matching `selectorTag` in a rendered string. */
function attrsOf(html: string, tag: string): string | null {
  const match = new RegExp(`<${tag}\\b([^>]*)>`).exec(html);
  return match ? match[1]! : null;
}

describe("native controls receive the description", () => {
  it("Input forwards aria-describedby to the <input>", () => {
    const html = renderToStaticMarkup(
      createElement(Input, { id: "x", "aria-describedby": NOTE_ID }),
    );
    expect(attrsOf(html, "input")).toContain(`aria-describedby="${NOTE_ID}"`);
  });

  it("Textarea forwards aria-describedby to the <textarea>", () => {
    const html = renderToStaticMarkup(
      createElement(Textarea, { id: "x", "aria-describedby": NOTE_ID }),
    );
    expect(attrsOf(html, "textarea")).toContain(`aria-describedby="${NOTE_ID}"`);
  });
});

describe("PhoneConsent, the component that got this wrong", () => {
  const base = {
    phone: "5555551212",
    checked: false,
    onChange: () => {},
    id: "consentBox",
  };

  it("forwards describedById to the checkbox itself", () => {
    const html = renderToStaticMarkup(
      createElement(PhoneConsent, { ...base, describedById: NOTE_ID }),
    );
    const input = attrsOf(html, "input");
    expect(input, "no <input> rendered").not.toBeNull();
    expect(input).toContain(`aria-describedby="${NOTE_ID}"`);
    // The description belongs on the control, not on the wrapping label.
    expect(attrsOf(html, "label")).not.toContain("aria-describedby");
  });

  it("emits no aria-describedby when none is asked for", () => {
    // Without this, the test above would pass against a component that
    // hard-coded the attribute, which proves nothing about forwarding.
    const html = renderToStaticMarkup(createElement(PhoneConsent, base));
    expect(attrsOf(html, "input") ?? "").not.toContain("aria-describedby");
  });

  /**
   * The trap itself, asserted rather than described.
   *
   * Passing the hyphenated attribute straight through is the mistake that was
   * actually made. It type-checks, it greps, and it does nothing. If a future
   * change makes this path start working, that is fine and this test should be
   * updated; what must never happen is it silently doing nothing again while a
   * source-level test reports success.
   */
  it("does NOT pick up a raw aria-describedby attribute, which is why the prop exists", () => {
    const html = renderToStaticMarkup(
      createElement(PhoneConsent, {
        ...base,
        ...({ "aria-describedby": NOTE_ID } as Record<string, string>),
      }),
    );
    expect(attrsOf(html, "input") ?? "").not.toContain(NOTE_ID);
  });

  it("keeps the checkbox unticked and not required, which is the TCPA posture", () => {
    // Guards the consent rules while this file is already rendering the thing.
    const html = renderToStaticMarkup(createElement(PhoneConsent, base));
    const input = attrsOf(html, "input") ?? "";
    expect(input).not.toContain("checked");
    expect(input).not.toContain("required");
  });
});
