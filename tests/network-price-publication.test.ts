import { describe, expect, it } from "vitest";

import { priceIsPublishable } from "@/lib/queries/network";

/**
 * WHEN A NUMBER ABOUT SOMEBODY ELSE'S BUSINESS MAY BE PUBLISHED.
 *
 * The figures on a network card did not come from a document. They came from a
 * sales relationship, which means they move, and a stale "from $X" on this
 * site is a price claim Acme Advisory cannot support about a business
 * it does not control. So publication is gated on four separate things, and
 * the gate is AND, never OR:
 *
 *   a label            - there is a number to show
 *   a qualification    - the words that say what the number depends on
 *   a confirmation     - a timestamp AND the person who checked it
 *   an unexpired date  - or no expiry at all
 *
 * Each `false` case below is one of those four failing on its own, because a
 * gate that only rejects the completely-empty row is not a gate. The
 * confirmation pair is tested in BOTH broken directions: a timestamp with no
 * person names nobody, and a person with no timestamp is not a record.
 *
 * `now` is passed explicitly everywhere. A test that reads the wall clock
 * passes today and fails on the boundary day, and this rule's whole subject is
 * a date.
 */

type PriceRow = Parameters<typeof priceIsPublishable>[0];

const NOW = new Date("2026-08-20T12:00:00.000Z");
const YESTERDAY = new Date("2026-08-19T12:00:00.000Z");
const NEXT_YEAR = new Date("2027-08-20T12:00:00.000Z");

/** The complete, confirmed, unexpired row. Every case below is this minus one. */
const complete: PriceRow = {
  priceLabel: "From $420,000 USD",
  priceQualification:
    "Developer pricing as quoted to Alex. Subject to availability, unit selection, and the developer's own contract.",
  priceConfirmedAt: new Date("2026-08-18T09:00:00.000Z"),
  priceConfirmedBy: "owner@example.com",
  priceValidThrough: NEXT_YEAR,
};

const withOut = (patch: Partial<PriceRow>): PriceRow => ({ ...complete, ...patch });

describe("priceIsPublishable", () => {
  it("publishes the complete, confirmed, unexpired row", () => {
    /**
     * THE ANCHOR. Every `false` assertion below is worthless if the function
     * returns false unconditionally - the whole suite would pass while no
     * price could ever render. This is the positive case that makes the
     * negatives mean something.
     */
    expect(priceIsPublishable(complete, NOW)).toBe(true);
  });

  const refusals: [string, PriceRow][] = [
    [
      "there is no label - nothing to publish",
      withOut({ priceLabel: null }),
    ],
    [
      "the label is present but the qualification is missing - an unqualified figure is a price claim",
      withOut({ priceQualification: null }),
    ],
    [
      "label and qualification but nobody confirmed it",
      withOut({ priceConfirmedAt: null, priceConfirmedBy: null }),
    ],
    [
      "a confirmation timestamp with no confirming person - a record that names nobody",
      withOut({ priceConfirmedBy: null }),
    ],
    [
      "a confirming person with no timestamp - the branch that DIFFERS from the row above",
      withOut({ priceConfirmedAt: null }),
    ],
    [
      "the price expired yesterday",
      withOut({ priceValidThrough: YESTERDAY }),
    ],
  ];

  it.each(refusals)("refuses to publish when %s", (_why, row) => {
    expect(priceIsPublishable(row, NOW)).toBe(false);
  });

  it("treats an empty string label as no label, not as a label", () => {
    // The columns are nullable, but a form that writes "" instead of NULL is
    // ordinary. An empty label that counted as present would render an empty
    // price block with a qualification underneath it and no number.
    expect(priceIsPublishable(withOut({ priceLabel: "" }), NOW)).toBe(false);
    expect(priceIsPublishable(withOut({ priceQualification: "" }), NOW)).toBe(
      false,
    );
    expect(priceIsPublishable(withOut({ priceConfirmedBy: "" }), NOW)).toBe(
      false,
    );
  });

  it("publishes a confirmed price that carries NO expiry at all", () => {
    // The branch that differs from the expiry case: a null validThrough is
    // "no stated end", not "expired". Reading null as expired would silently
    // blank every price the editor did not put a date on.
    expect(
      priceIsPublishable(withOut({ priceValidThrough: null }), NOW),
    ).toBe(true);
  });

  it("is still publishable on the last day it is valid", () => {
    // The boundary. The rule is `validThrough < now` rejects, so a price whose
    // validity ends exactly now is still good - an off-by-one here silently
    // un-publishes a live price a day early, which nobody reports as a bug.
    expect(
      priceIsPublishable(withOut({ priceValidThrough: new Date(NOW) }), NOW),
    ).toBe(true);
  });

  it("expires one millisecond after its validity ends", () => {
    // The other side of the same boundary, so the assertion above cannot be
    // satisfied by a comparison that never rejects.
    const validThrough = new Date(NOW.getTime() - 1);
    expect(priceIsPublishable(withOut({ priceValidThrough: validThrough }), NOW)).toBe(
      false,
    );
  });

  it("the same row publishes or does not purely on the clock it is given", () => {
    /**
     * VERIFY THE VERIFIER for the `now` parameter itself. If the function
     * ignored its argument and read the wall clock, the expiry cases above
     * would still pass today and start failing on 2027-08-20 with no code
     * change. One row, two clocks, two answers.
     */
    const row = withOut({ priceValidThrough: new Date("2026-09-01T00:00:00.000Z") });
    expect(priceIsPublishable(row, new Date("2026-08-31T23:59:59.000Z"))).toBe(true);
    expect(priceIsPublishable(row, new Date("2026-09-01T00:00:01.000Z"))).toBe(false);
  });
});
