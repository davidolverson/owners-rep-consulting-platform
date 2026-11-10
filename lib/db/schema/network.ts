import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * THE CONNECTED NETWORK. Curated doorways, not owned inventory.
 *
 * Every row here is a link to a business that is NOT Acme Advisory.
 * That is the whole reason this table exists as content rather than as a coded
 * array: the relationship wording is a legal statement about somebody else's
 * business, and it has to be editable by the person who can be held to it
 * without a deploy.
 *
 * The invariants below are the ones that would be a claim if they were wrong,
 * so they are enforced by the DATABASE and not only by the action layer:
 *
 *   - a price cannot be shown without the words that qualify it
 *   - a confirmation is a timestamp AND a person, never one of the two
 *   - an image cannot be shown without alt text
 *   - at most one PUBLISHED entry may be the featured one
 *
 * A price that is published but unconfirmed or expired is not a database
 * error - it is a price the public projection must simply not render. That
 * rule lives in lib/queries/network.ts, tested, because "hide it" is a display
 * decision and "reject the row" would lock Alex out of drafting.
 */
export const networkEntries = pgTable(
  "network_entries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),

    /**
     * Stable machine key. This is what analytics events and network leads
     * store, so it must survive a title change: renaming "Example Homes" in
     * the CMS must not orphan every event and lead that referenced it.
     * Lowercase, hyphenated, validated in lib/validators/network.ts.
     */
    key: varchar("key", { length: 64 }).notNull(),

    title: varchar("title", { length: 120 }).notNull(),
    eyebrow: varchar("eyebrow", { length: 120 }).notNull(),

    /**
     * What Acme Advisory actually is to this destination, in public
     * words. "Third-party development" is a disclosure; "our development"
     * would be a claim. See governance/COMPLIANCE_SECURITY.md.
     */
    relationshipLabel: varchar("relationship_label", { length: 160 }).notNull(),

    summary: varchar("summary", { length: 500 }).notNull(),
    locationLabel: varchar("location_label", { length: 160 }),

    /**
     * Where the card sends people. HTTPS only, host-allowlisted server-side.
     * Never rendered from user input without going through the validator: a
     * CMS field that becomes an href is an open-redirect surface.
     */
    externalUrl: varchar("external_url", { length: 500 }).notNull(),

    primaryCtaLabel: varchar("primary_cta_label", { length: 80 }).notNull(),

    /** Whether this destination offers the "Ask Alex" intake path. */
    secondaryCtaEnabled: boolean("secondary_cta_enabled")
      .notNull()
      .default(false),

    // ---- Price, and the evidence that lets it be published --------------
    //
    // The one figure in this feature that came from a person rather than a
    // document. It publishes only when a named human has confirmed it, and it
    // stops publishing when it expires. Both halves are checked in the query.
    priceLabel: varchar("price_label", { length: 160 }),
    priceQualification: text("price_qualification"),
    priceConfirmedAt: timestamp("price_confirmed_at", { withTimezone: true }),
    priceConfirmedBy: varchar("price_confirmed_by", { length: 255 }),
    /** Admin-only. Where the number came from. Never rendered publicly. */
    priceSourceNote: text("price_source_note"),
    priceValidThrough: timestamp("price_valid_through", {
      withTimezone: true,
    }),

    // ---- Media ----------------------------------------------------------
    /** References site_media.key. Served through /api/media/[...key]. */
    imageKey: varchar("image_key", { length: 160 }),
    imageAlt: varchar("image_alt", { length: 240 }),
    /** Admin-only provenance. Who licensed this, and under what terms. */
    mediaRightsNote: text("media_rights_note"),

    /** Destination-specific disclosure, shown with the card, not hidden. */
    disclosure: text("disclosure"),

    displayOrder: integer("display_order").notNull().default(0),

    /** The one large editorial card. At most one published row may hold it. */
    featured: boolean("featured").notNull().default(false),

    /**
     * Drafts are the DEFAULT. A row seeded by a migration must not become a
     * public statement about somebody else's business until a human publishes
     * it deliberately.
     */
    published: boolean("published").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("network_entries_key_idx").on(t.key),

    /** The public read: published rows in owner order. */
    index("network_entries_published_order_idx")
      .on(t.published, t.displayOrder)
      .where(sql`${t.published}`),

    /**
     * At most ONE published featured entry, enforced by the database.
     *
     * A unique index over a constant expression, restricted to the rows that
     * matter: two published+featured rows would collide on the same key. The
     * action layer also checks, but a check in application code loses to a
     * second admin tab, and "two giant hero cards" is a layout break the tests
     * would not see because both rows are individually valid.
     */
    uniqueIndex("network_entries_one_featured_idx")
      .on(sql`(true)`)
      .where(sql`${t.published} and ${t.featured}`),

    /** A price with no qualification is an unqualified price claim. */
    check(
      "network_entries_price_qualified",
      sql`${t.priceLabel} is null or ${t.priceQualification} is not null`,
    ),

    /**
     * A confirmation names a person and a moment, or it is not a record.
     * Same rule, same reason, as the TCPA consent pairing on leads.
     */
    check(
      "network_entries_price_confirmation_paired",
      sql`(${t.priceConfirmedAt} is null) = (${t.priceConfirmedBy} is null)`,
    ),

    /** An image with no alt text is an accessibility defect we can prevent. */
    check(
      "network_entries_image_alt_present",
      sql`${t.imageKey} is null or ${t.imageAlt} is not null`,
    ),
  ],
);

export type NetworkEntry = typeof networkEntries.$inferSelect;
export type NewNetworkEntry = typeof networkEntries.$inferInsert;
