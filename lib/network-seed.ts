/**
 * THE FIVE CONNECTED NETWORK ENTRIES, AS DATA.
 *
 * WHY THIS IS A SEED AND NOT A MIGRATION
 *
 * Every row below is business CONTENT about somebody else's company - a
 * relationship label, a summary, a price qualification. That is exactly the
 * material lib/db/schema/network.ts says has to be correctable by the person
 * who can be held to it, without a deploy. A migration that INSERTs this copy
 * makes it un-editable in practice: the words become a code artifact, an
 * operator's correction in the admin is invisible to the repo, and any
 * environment rebuilt from the migration chain silently reverts to whatever
 * this file said on the day it was written. So the words are seeded by an
 * idempotent script (scripts/seed-network.ts) that an operator runs once, and
 * the admin owns them from that moment on.
 *
 * ⛔ ALL FIVE SEED AS `published: false`.
 *
 * Every one of these rows is a public statement about a business that is NOT
 * Acme Advisory. None of them may become live because a script ran.
 * A human publishes each one deliberately in the admin, after reading what it
 * says. The `published: false` literal type below makes seeding a published
 * row a COMPILE error, not a review comment.
 *
 * Copy is approved wording. Plain hyphens only, no em dashes. Do not reword
 * one surface. Nothing here claims Acme Advisory owns, develops,
 * builds, sells, or exclusively represents any of these destinations, and
 * nothing here asserts a license, insurance, performance, inventory, or
 * availability fact about them.
 */

import type { NetworkKey } from "./network";

export type NetworkSeedEntry = {
  key: NetworkKey;
  title: string;
  eyebrow: string;
  relationshipLabel: string;
  summary: string;
  locationLabel: string;
  externalUrl: string;
  primaryCtaLabel: string;
  secondaryCtaEnabled: boolean;
  displayOrder: number;
  featured: boolean;
  /**
   * Literal `false`, not `boolean`. A future edit that tries to seed a live
   * row fails `tsc`, which is the only place that guard cannot be forgotten.
   */
  published: false;

  /**
   * A confirmed price, or nothing. There is no half state.
   *
   * All five fields travel together deliberately: the database rejects a
   * label without its qualification, and rejects a confirmation timestamp
   * without a confirming person. Making them one optional object here means
   * a future edit cannot supply three of the five and discover the fourth
   * missing at INSERT time, in a script, against a live database.
   */
  price?: {
    label: string;
    qualification: string;
    /** Admin-only. Where the number came from and who stood behind it. */
    sourceNote: string;
    /** The account recorded as having confirmed it. Never a display name. */
    confirmedBy: string;
    /** ISO date. After this, the price stops rendering. See the note above. */
    validThrough: string;
  };
};

/**
 * The columns `--force-copy` is allowed to refresh on a row that already
 * exists.
 *
 * These are the WORDS and the (host-allowlisted) destination. Deliberately
 * absent, and never written by a refresh:
 *
 *   - `published`  - refreshing it would unpublish a live entry
 *   - `featured`   - operator layout decision, and a DB-level uniqueness
 *   - `displayOrder` - operator ordering decision
 *   - every price column - a price republishes only on a named human's
 *     confirmation, so a script must never restore, clear, or re-date one
 *   - every media column - image rights are a per-asset legal fact
 *   - `secondaryCtaEnabled` - a behaviour toggle (does this destination take
 *     "Ask Alex" intake right now), not copy. Whether an intake path is
 *     open is an operational decision, so the seed sets it on INSERT only.
 */
export const NETWORK_SEED_COPY_FIELDS = [
  "title",
  "eyebrow",
  "relationshipLabel",
  "summary",
  "locationLabel",
  "externalUrl",
  "primaryCtaLabel",
] as const satisfies readonly (keyof NetworkSeedEntry)[];

export type NetworkSeedCopyField = (typeof NETWORK_SEED_COPY_FIELDS)[number];

/* ---------------------------------------------------------------------------
 * DEMO PRICE ON THE FEATURED ENTRY
 * ---------------------------------------------------------------------------
 *
 * All entries below are fictional placeholders. The featured entry carries a
 * sample price so the price-publication path can be exercised end to end.
 *
 * `price_confirmed_by` does not mean "somebody proved this number is right".
 * It means a NAMED account stands behind it and can be asked: ATTRIBUTION, not
 * accuracy. The qualification carries the accuracy caveat to the reader, and
 * `network_entries_price_qualified` makes it impossible to publish the figure
 * without it.
 *
 * THE VALID-THROUGH DATE IS THE REAL GUARD. `priceIsPublishable` in
 * lib/queries/network.ts stops rendering the price the moment it lapses, and
 * the card keeps working without it.
 *
 * MEDIA: every entry seeds with NULL imageKey / imageAlt. Only add artwork you
 * have the rights to, and record the grant in `mediaRightsNote`.
 * ------------------------------------------------------------------------- */

/**
 * The five entries, in display order.
 *
 * `disclosure` is NULL on all five on purpose: the shared NETWORK_DISCLOSURE
 * in lib/network.ts is rendered on every network surface and already covers
 * separate-business, separate-terms, and no-guarantee. A per-row disclosure is
 * for a destination that needs something the shared text does not say, and a
 * duplicate of the shared text would be one more copy to keep in sync.
 */
export const NETWORK_SEED_ENTRIES: readonly NetworkSeedEntry[] = [
  {
    key: "partner-resort",
    displayOrder: 10,
    featured: true,
    secondaryCtaEnabled: true,
    eyebrow: "FEATURED INTERNATIONAL OPPORTUNITY",
    relationshipLabel:
      "FEATURED INTERNATIONAL OPPORTUNITY · THIRD-PARTY DEVELOPMENT",
    title: "EXAMPLE RESORT RESIDENCES",
    locationLabel: "COASTAL REGION · INTERNATIONAL",
    summary:
      "A residential opportunity shaped around coastal living, resident beach-club access, wellness-focused amenities, and the energy of the coast.",
    externalUrl: "https://resort.example.com/",
    primaryCtaLabel: "Visit Official Website ↗",
    published: false,
    // See the EXAMPLE RESORT PRICE block above for what this confirmation does and
    // does not assert. The asterisk on the label is what the qualification
    // answers, so the two are written to be read together or not at all.
    price: {
      label: "INTERNATIONAL OWNERSHIP OPPORTUNITIES FROM $250,000*",
      qualification:
        "*Pricing was supplied by the sales relationship and is subject to current inventory, availability, change, and the developer's controlling documents. Confirm current pricing before relying on it.",
      sourceNote:
        "Demo value for the template. Replace with a real, attributed figure or remove the price block.",
      confirmedBy: "owner@example.com",
      validThrough: "2026-11-18",
    },
  },
  {
    key: "partner-homes",
    displayOrder: 20,
    featured: false,
    secondaryCtaEnabled: true,
    eyebrow: "LUXURY NEW CONSTRUCTION",
    relationshipLabel: "LUXURY NEW CONSTRUCTION",
    title: "EXAMPLE HOMES",
    locationLabel: "EXAMPLE COUNTY",
    summary:
      "A small collection of new-construction homes from an example builder partner.",
    externalUrl: "https://homes.example.com/",
    primaryCtaLabel: "Explore Example Homes ↗",
    published: false,
  },
  {
    key: "partner-platform",
    displayOrder: 30,
    featured: false,
    secondaryCtaEnabled: true,
    eyebrow: "REAL ESTATE PLATFORM",
    relationshipLabel: "REAL ESTATE PLATFORM",
    title: "EXAMPLE PLATFORM",
    locationLabel: "REGIONAL",
    summary:
      "Search homes, explore the state markets, request a valuation, or connect with a local specialist for buying, selling, investing, and relocation.",
    externalUrl: "https://platform.example.com/",
    primaryCtaLabel: "Explore Example Platform ↗",
    published: false,
  },
  {
    key: "partner-network",
    displayOrder: 40,
    featured: false,
    secondaryCtaEnabled: true,
    eyebrow: "AGENT GROWTH AND INVESTOR NETWORK",
    relationshipLabel: "AGENT GROWTH AND INVESTOR NETWORK",
    title: "EXAMPLE NETWORK",
    locationLabel: "ANYTOWN",
    summary:
      "An example agent and investor network: training, education, and partner programs.",
    externalUrl: "https://network.example.com/",
    primaryCtaLabel: "Explore Example Network ↗",
    published: false,
  },
  {
    key: "partner-brokerage",
    displayOrder: 60,
    featured: false,
    secondaryCtaEnabled: true,
    eyebrow: "BUY AND SELL LOCALLY",
    relationshipLabel: "REAL ESTATE BROKERAGE · EXAMPLE BROKERAGE",
    title: "EXAMPLE REALTY",
    locationLabel: "ANYTOWN",
    summary:
      "An example local brokerage: search listings, buy or sell a home, and see your home value.",
    externalUrl: "https://brokerage.example.com/",
    primaryCtaLabel: "Explore Example Realty ↗",
    published: false,
  },
  {
    key: "partner-community",
    displayOrder: 70,
    featured: false,
    secondaryCtaEnabled: true,
    eyebrow: "A PROPOSED NEIGHBORHOOD",
    /**
     * ⛔⛔ TWO CLAIMS ARE FORBIDDEN ON THIS ROW, AND BOTH ARE EASY TO MAKE.
     *
     * 1. DO NOT NAME A DEVELOPER OR PARENT ORGANIZATION the source documents
     *    do not support, in any wording, in any field.
     *
     * 2. IT IS PROPOSED, NOT BUILT. The word "proposed" is in the eyebrow, the
     *    summary and the disclosure on purpose. Dropping it turns a plan into
     *    an availability claim.
     *
     * ⛔ No unit count, no square footage, no price, no absorption or return
     * figure. A partner-facing page carrying returns is a general
     * solicitation problem.
     */
    relationshipLabel: "PROPOSED HOUSING DEVELOPMENT · THIRD-PARTY PROJECT",
    title: "EXAMPLE COMMUNITY",
    locationLabel: "SOUTHPORT",
    summary:
      "An example proposed cottage-court neighborhood: compact homes around shared green space.",
    externalUrl: "https://community.example.com/",
    primaryCtaLabel: "Explore Example Community ↗",
    published: false,
  },
  {
    key: "partner-builder",
    displayOrder: 50,
    featured: false,
    secondaryCtaEnabled: true,
    eyebrow: "CONSTRUCTION AND RENOVATION",
    relationshipLabel: "CONSTRUCTION AND RENOVATION",
    title: "ACME CONSTRUCTION",
    locationLabel: "REGIONAL",
    summary:
      "For construction execution, renovations, additions, and investor projects, visit the dedicated Acme Construction platform.",
    externalUrl: "https://builder.example.com/",
    primaryCtaLabel: "Visit Acme Construction ↗",
    published: false,
  },
];
