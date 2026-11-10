import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Owner-editable site content. Lets Alex manage social proof from the admin
 * instead of a code change. Testimonials surface on the homepage + drive the
 * Review schema when published.
 */
export const testimonials = pgTable(
  "testimonials",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    author: varchar("author", { length: 120 }).notNull(),
    /** e.g. "Homeowner" or "Realtor, Example Realty". */
    role: varchar("role", { length: 120 }),
    /** e.g. "Midtown, Anytown". */
    location: varchar("location", { length: 120 }),
    /** 1-5; null if the source wasn't a star review. */
    rating: integer("rating"),
    quote: text("quote").notNull(),
    /** Optional slug from lib/projects.ts to deep-link the project. */
    projectSlug: varchar("project_slug", { length: 120 }),
    /** Hidden until the owner publishes. */
    published: boolean("published").notNull().default(true),
    /** Lower sorts first on the homepage. */
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("testimonials_published_sort_idx").on(t.published, t.sortOrder)],
);

export type Testimonial = typeof testimonials.$inferSelect;
export type NewTestimonial = typeof testimonials.$inferInsert;

/**
 * Owner-uploaded image overrides, keyed by a stable string (e.g.
 * "project:northside-kitchen:after", "about:portrait"). The public site uses
 * the override when a key exists, else falls back to the bundled placeholder.
 * Bytes stored as base64 (same low-volume approach as lead photos).
 */
export const siteMedia = pgTable("site_media", {
  key: varchar("key", { length: 160 }).primaryKey(),
  contentType: varchar("content_type", { length: 100 }).notNull(),
  byteSize: integer("byte_size").notNull(),
  dataBase64: text("data_base64").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type SiteMedia = typeof siteMedia.$inferSelect;
export type NewSiteMedia = typeof siteMedia.$inferInsert;

/**
 * Owner-editable site-wide settings. Singleton row (id is always the literal
 * "singleton" - there is exactly one, seeded by the migration, never inserted
 * again).
 *
 * `hourly_rate_cents` IS THE PUBLISHED RATE. Not an override of a "real" rate
 * kept in code: this row is what the public pages, the structured data, the
 * client-facing emails and new engagements all price from, through
 * lib/queries/settings.ts. DEFAULT_HOURLY_RATE_CENTS is the fallback served
 * when this is null or unreadable, and nothing else.
 *
 * Every change is recorded in siteSettingChanges below, in the same
 * transaction. Money stays integer cents, same rule as everywhere else.
 */
export const siteSettings = pgTable("site_settings", {
  id: varchar("id", { length: 20 }).primaryKey().default("singleton"),
  /** Overrides DEFAULT_HOURLY_RATE_CENTS when set. Null = use the coded default. */
  hourlyRateCents: integer("hourly_rate_cents"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type SiteSettings = typeof siteSettings.$inferSelect;

/**
 * An append-only record of every change to a published business setting.
 *
 * WHY A SEPARATE TABLE AND NOT JUST updated_at
 * site_settings is a singleton overwritten in place, so the moment a rate
 * changes the previous one is gone and nobody knows who changed it. This is a
 * price the business publishes and bills at: "it says $400 now" does not answer
 * "what were we charging on the 3rd, and who decided that". This table does.
 *
 * Written in the SAME transaction as the setting it describes. A rate that
 * moved with no row here is a silent change; a row here describing a write that
 * did not land is a false record. Both are worse than no audit trail.
 *
 * Append-only by convention - nothing in the app updates or deletes a row.
 */
export const siteSettingChanges = pgTable(
  "site_setting_changes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** Which setting moved. One key in use today, named so it can hold more. */
    settingKey: varchar("setting_key", { length: 64 }).notNull(),
    /** Integer cents, same rule as everywhere. Null = there was no prior value. */
    oldValueCents: integer("old_value_cents"),
    newValueCents: integer("new_value_cents").notNull(),
    /**
     * Who did it. The id is the durable link; the email is copied in at write
     * time so the record still reads correctly if that account is later
     * renamed or removed.
     */
    actorUserId: varchar("actor_user_id", { length: 64 }).notNull(),
    actorEmail: varchar("actor_email", { length: 255 }).notNull(),
    /**
     * The effective point: when the write succeeded and the new value started
     * controlling new pricing. Kept distinct from created_at deliberately -
     * they are the same instant today, and merging them would erase the
     * difference the moment a scheduled or corrected change exists.
     */
    effectiveAt: timestamp("effective_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("site_setting_changes_key_time_idx").on(t.settingKey, t.effectiveAt),
  ],
);

export type SiteSettingChange = typeof siteSettingChanges.$inferSelect;
export type NewSiteSettingChange = typeof siteSettingChanges.$inferInsert;

/** The only setting key in use today. Never retyped at a call site. */
export const HOURLY_RATE_SETTING_KEY = "hourly_rate_cents";

/**
 * Who may change a commercial term.
 *
 * WHY THIS IS NOT A COLUMN ON THE USER TABLE
 * lib/db/schema/auth.ts is regenerated by `npm run auth:generate`, so anything
 * added there is one command away from being wiped. This lives beside the rate
 * it protects instead.
 *
 * WHY IT EXISTS AT ALL
 * A session proves somebody logged in. It does not prove they may set a price.
 * Both the owner and Alex hold admin accounts on this site, and they are not
 * interchangeable: Alex is the Business Owner and owns the published rate,
 * the owner runs the platform and explicitly cannot approve a commercial term on
 * Alex's behalf. Before this table, `requireSession()` was the only gate on
 * the rate, so those two accounts had identical commercial power.
 *
 * A row here means: this user may change a published commercial term. There is
 * no hierarchy, no permission strings, and no roles table - one grant, checked
 * in one place (lib/auth/authority.ts). Grants are made by migration or by
 * hand; there is deliberately no UI to grant authority to yourself.
 */
export const commercialAuthority = pgTable("commercial_authority", {
  /** Matches user.id from the Better Auth schema. */
  userId: text("user_id").primaryKey(),
  /** Copied in at grant time so the record reads correctly if the account goes. */
  userEmail: varchar("user_email", { length: 255 }).notNull(),
  /** Who granted it, or which migration did. */
  grantedBy: varchar("granted_by", { length: 255 }).notNull(),
  /** Why this person holds it, in words. */
  note: text("note"),
  grantedAt: timestamp("granted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type CommercialAuthority = typeof commercialAuthority.$inferSelect;
