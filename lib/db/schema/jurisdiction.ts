import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { engagements } from "./invoicing";

/**
 * The jurisdiction gate. One review per engagement, recorded before that
 * engagement is allowed to become active or billable.
 *
 * WHAT THIS IS NOT
 * It is not a compliance engine and it must never grow into one. No table here
 * encodes the licensing law of any state, province, or country, and nothing in
 * the application decides whether a given activity is regulated somewhere. That
 * determination is a qualified human's to make. Software's only job is to prove
 * that somebody made it, recorded it, and signed their name to it before money
 * started moving.
 *
 * The distinction matters because the opposite design is very tempting and very
 * wrong: a rules table would be stale the moment a jurisdiction changed, would
 * be trusted precisely because it looked authoritative, and would quietly turn
 * a clerical omission into a legal opinion nobody actually gave.
 *
 * WHY IT LIVES BESIDE THE ENGAGEMENT AND NOT INSIDE IT
 * `engagements` carries commercial terms and is edited freely, by design, so
 * a rate change can apply going forward. A gate decision is evidence about a
 * point in time and must not be casually overwritten by an unrelated edit to
 * the row it guards. Separate table, separate lifecycle, separate audit.
 *
 * REVIEW-NOTE, REVIEW-NOTE; verifiable condition REVIEW-NOTE.
 */

/**
 * `pending` is the ONLY safe default. A review row that exists but has not been
 * decided must not read as permission, which is exactly what would happen if
 * this defaulted to anything else or if the column were nullable.
 */
export const jurisdictionDispositionEnum = pgEnum("jurisdiction_disposition", [
  "pending",
  "proceed",
  "proceed_with_bounded_scope",
  "local_review_required",
  "refer",
  "decline",
]);

export const jurisdictionDeliveryModeEnum = pgEnum("jurisdiction_delivery_mode", [
  "remote",
  "on_site",
  "mixed",
]);

export const jurisdictionReviews = pgTable(
  "jurisdiction_reviews",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),

    /**
     * RESTRICT, matching the rest of the financial graph. Deleting an
     * engagement that has a recorded determination should be a loud database
     * error, not a silent loss of the evidence that the determination happened.
     */
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "restrict" }),

    /* ---- Where the client and the project actually are ------------------ */
    clientCountry: varchar("client_country", { length: 80 }).notNull(),
    /** Nullable because not every country has a relevant subdivision. */
    clientRegion: varchar("client_region", { length: 120 }),
    projectCountry: varchar("project_country", { length: 80 }).notNull(),
    projectRegion: varchar("project_region", { length: 120 }),

    /* ---- What is actually being done ------------------------------------ */
    deliveryMode: jurisdictionDeliveryModeEnum("delivery_mode").notNull(),
    /** The intended Offer, in the business's own vocabulary. */
    offer: varchar("offer", { length: 160 }).notNull(),
    /**
     * The activities Alex will actually perform. Deliberately free text and
     * deliberately separate from `offer`: the Offer is what was sold, and this
     * is what will be done, and the gap between those two is exactly where
     * advisory work turns into supervision without anyone deciding to.
     */
    activities: text("activities").notNull(),
    /**
     * Which regulated activities were considered. Nullable, but "nothing was
     * identified" should be written down as such rather than left blank, which
     * is why the completeness rule in lib/jurisdiction/gate.ts treats an empty
     * string and a null the same way.
     */
    regulatedActivities: text("regulated_activities"),

    /* ---- Determinations, recorded only when triggered -------------------- */
    licensingDetermination: text("licensing_determination"),
    travelAuthorisationDetermination: text("travel_authorisation_determination"),
    /** Not optional: every engagement processes personal data. */
    privacyConsideration: text("privacy_consideration").notNull(),
    /** Not optional: the entity and owner are US persons on every engagement. */
    sanctionsConsideration: text("sanctions_consideration").notNull(),
    taxConsideration: text("tax_consideration"),

    /* ---- The decision ---------------------------------------------------- */
    disposition: jurisdictionDispositionEnum("disposition")
      .notNull()
      .default("pending"),
    /**
     * Required when the disposition is `proceed_with_bounded_scope`. A bounded
     * scope whose bound is not written down is just a proceed, and it would be
     * indistinguishable from one six months later when it mattered.
     */
    boundedScopeLimitation: text("bounded_scope_limitation"),

    /* ---- Attribution ----------------------------------------------------- */
    reviewedBy: varchar("reviewed_by", { length: 320 }).notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    /**
     * One review per engagement. Two rows would mean two answers, and the
     * guard would have to pick one, which is not a decision code should make.
     */
    uniqueIndex("jurisdiction_reviews_engagement_key").on(t.engagementId),
    index("jurisdiction_reviews_disposition_idx").on(t.disposition),
    /**
     * The bounded-scope rule enforced in the database as well as the service
     * layer. The application guard is the one that produces a good error
     * message; this one is what makes the rule true even for a direct SQL
     * insert during a migration or a manual fix.
     *
     * ⛔ THE PREDICATE USED TO BE `length(btrim(x)) > 0` AND THAT WAS WRONG.
     * JUR-001 (REVIEW-NOTE): one-argument `btrim` strips
     * SPACES ONLY - not tabs, not newlines, not carriage returns. Measured on a
     * real database, `btrim(E'\t\n  \t')` has length 5, so a "limitation" made
     * entirely of whitespace was ACCEPTED. The `'   '` case only ever failed
     * because spaces happen to be the one class btrim handles.
     *
     * The rule this constraint is actually trying to express is "contains at
     * least one non-whitespace character", so it now says that directly. The
     * POSIX class covers space, tab, newline, carriage return, form feed and
     * vertical tab in one expression, which is harder to get subtly wrong than
     * enumerating them into a two-argument btrim.
     *
     * This is the DB-level backstop. The Zod validator's `.trim()` already
     * covers the form, and that is precisely why this must not depend on it -
     * the whole point is to hold for a direct insert that never sees the app.
     */
    check(
      "jurisdiction_reviews_bounded_scope_needs_limitation",
      sql`${t.disposition} <> 'proceed_with_bounded_scope' or (${t.boundedScopeLimitation} is not null and ${t.boundedScopeLimitation} ~ '[^[:space:]]')`,
    ),
  ],
);

export type JurisdictionReview = typeof jurisdictionReviews.$inferSelect;
export type NewJurisdictionReview = typeof jurisdictionReviews.$inferInsert;
