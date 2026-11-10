/**
 * The two string guards every outbound email needs, in ONE place so all three
 * notifiers share an implementation rather than three that drift.
 *
 * Fixes EMAIL-001 and EMAIL-002 (REVIEW-NOTE).
 *
 * WHY A SHARED MODULE AND NOT A LOCAL HELPER PER FILE
 *
 * SEC-001's wiring guard passed while `addExpenseReceipt` was unprotected,
 * because it asserted that the FILE called the check rather than that every
 * write site did. Three copies of a helper is the same trap one layer up: the
 * fourth sender copies whichever file has the older copy. One export, and
 * `tests/email-injection.test.ts` asserts per CALL SITE, not per file.
 *
 * WHAT THE TWO GUARDS ARE FOR, AND WHY THEY ARE NOT INTERCHANGEABLE
 *
 *   headerSafe  - for a value going into a HEADER-SHAPED field (a subject) or a
 *                 single-line `Label: value` row. Control characters are not
 *                 content there, they are structure. Collapsed to spaces.
 *
 *   indentBlock - for genuinely multi-line free text (project details, a
 *                 cancellation reason). Its newlines ARE content, so they are
 *                 kept - but every line is pushed off column 0, which is the
 *                 property that stops it impersonating one of the application's
 *                 own lines. EMAIL-002 was a submitter writing
 *                 "Admin: https://evil.example/..." at column 0, above the real
 *                 footer, in an email the owner trusts.
 *
 * Collapsing a multi-line block with headerSafe would be safe and would destroy
 * the message. Indenting a subject would be neither. Picking the wrong one is
 * the mistake this comment exists to prevent.
 *
 * U+2028 and U+2029 are in scope on purpose. They are line terminators to more
 * parsers than people expect - including JavaScript's own regular expression
 * engine, where `.` and `$` stop at them. Every class below is built from a
 * STRING of escape sequences rather than a regex literal, so this file contains
 * no raw control byte of its own to be mangled by an editor or a diff tool.
 */

/** Every C0 control character, DEL, and the Unicode line/paragraph separators. */
const CONTROL_ANY = new RegExp("[\\u0000-\\u001F\\u007F\\u2028\\u2029]", "g");

/** The same set MINUS CR and LF, for text whose line breaks are content. */
const CONTROL_EXCEPT_BREAKS = new RegExp(
  "[\\u0000-\\u0009\\u000B\\u000C\\u000E-\\u001F\\u007F]",
  "g",
);

/** Anything that starts a new line somewhere. */
const ANY_BREAK = new RegExp("[\\r\\n\\u2028\\u2029]");

/** Every line-ending form, for splitting. A lone CR is one of them. */
const LINE_SPLIT = new RegExp("\\r\\n|\\r|\\n|\\u2028|\\u2029");

/**
 * A value safe to place in a subject or a single-line row: no control
 * character survives, and runs of whitespace collapse so the removal cannot be
 * read as deliberate spacing.
 */
export function headerSafe(value: string): string {
  return value.replace(CONTROL_ANY, " ").replace(/\s+/g, " ").trim();
}

/**
 * Multi-line free text, indented two spaces so no line of it begins at column
 * 0. A lone CR counts as a line ending here, which is the same gap EMAIL-003
 * found in the calendar escaper.
 */
export function indentBlock(value: string, indent = "  "): string {
  return value
    .replace(CONTROL_EXCEPT_BREAKS, "")
    .split(LINE_SPLIT)
    .map((line) => `${indent}${line}`)
    .join("\n");
}

/**
 * A `Label: value` block for a plain-text part. A value carrying newlines is
 * emitted as an indented block under its own label rather than flattened, so a
 * 2000-character topic stays readable without handing the submitter a line at
 * column 0.
 */
export function textRows(rows: [string, string][]): string {
  return rows
    .map(([label, value]) => {
      const v = String(value ?? "");
      return ANY_BREAK.test(v)
        ? `${label}:\n${indentBlock(v)}`
        : `${label}: ${headerSafe(v)}`;
    })
    .join("\n");
}
