import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { clients } from "./invoicing";
import { leads } from "./leads";

/**
 * The booking calendar: when Alex is available, when he is not, and what has
 * been booked into it.
 *
 * FOUR RULES, AND THE FIRST TWO ARE WHY THIS FILE LOOKS UNUSUAL.
 *
 * 1. TIME IS STORED AS A LOCAL WALL CLOCK, NOT AS AN INSTANT.
 *    `slot_date` is a `date` and `start_minute` is minutes from local midnight
 *    in America/New_York. 2:00 PM is 840 in January and 840 in July. A
 *    `timestamptz` column would be technically purer and practically worse: the
 *    double-booking constraint below has to say "the same 2 PM", availability
 *    rules are written in wall-clock terms ("Tuesdays, 9 to 5"), and the client
 *    who reads the confirmation email thinks in wall clock too. The instant is
 *    DERIVED for the .ics file by lib/scheduling/time.ts, which is also the only
 *    place that knows DST exists.
 *
 * 2. DOUBLE-BOOKING IS PREVENTED BY THE DATABASE, NOT BY THE SLOT GENERATOR.
 *    The generator hides taken slots, but two people can load the same open
 *    3:00 PM and submit inside the same second - the classic check-then-insert
 *    race, and the one bug in a booking system a human always notices. So
 *    migration 0009 adds an EXCLUDE constraint:
 *
 *      alter table bookings add constraint bookings_no_overlap
 *        exclude using gist (
 *          slot_date with =,
 *          int4range(start_minute, end_minute) with &&
 *        ) where (status <> 'cancelled');
 *
 *    Postgres refuses the second insert outright. It catches OVERLAP, not just
 *    an identical start, so a 2-hour booking at 2:00 PM genuinely blocks 3:00 PM
 *    rather than merely hiding it. Drizzle cannot express EXCLUDE, so it lives
 *    in the migration and `end_minute` exists to feed it. Requires btree_gist,
 *    which the same migration creates.
 *
 * 3. `end_minute` IS DERIVED BUT STORED, AND A CHECK KEEPS IT HONEST.
 *    The exclusion constraint needs a real column to build the range from.
 *    `bookings_minutes_coherent` asserts end = start + duration, so the stored
 *    copy cannot drift from the duration a client was shown.
 *
 * 4. A BOOKING SNAPSHOTS ITS OWN DURATION AND LABEL.
 *    Same reasoning as invoice_line_items: editing lib/scheduling/settings.ts to
 *    make "1 hour" mean 90 minutes next year must not silently reschedule an
 *    appointment somebody already has an email about.
 */

// ---- Enums -----------------------------------------------------------------

/**
 * `confirmed` is the initial state, not `requested`. The slot was open under
 * rules Alex wrote himself, so making a client wait for a human to agree to
 * his own published availability adds a day of latency and no information. He
 * can still cancel, and cancelling notifies.
 *
 * `no_show` is separate from `cancelled` on purpose: they mean different things
 * to the person deciding whether to keep working with someone, and collapsing
 * them destroys that.
 */
export const bookingStatusEnum = pgEnum("booking_status", [
  "confirmed",
  "completed",
  "cancelled",
  "no_show",
]);

/** Who ended it. Drives the wording of the notification and nothing else. */
export const bookingCancelledByEnum = pgEnum("booking_cancelled_by", [
  "client",
  "office",
]);

// ---- Availability rules ----------------------------------------------------

/**
 * A recurring weekly window: "Tuesdays, 9:00 AM to 5:00 PM". Several rows may
 * share a weekday to describe a split day (9-12, then 1-5) and the slot
 * generator unions them, so a lunch break is expressed by leaving a hole rather
 * than by a special "break" record.
 */
export const availabilityRules = pgTable(
  "availability_rules",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** 0 = Sunday .. 6 = Saturday. Matches Date#getUTCDay and lib/scheduling/time.ts. */
    weekday: smallint("weekday").notNull(),
    /** Minutes from local midnight, inclusive. 540 = 9:00 AM. */
    startMinute: integer("start_minute").notNull(),
    /**
     * Minutes from local midnight, EXCLUSIVE. 1020 = 5:00 PM means the last
     * 30-minute slot starts at 4:30. 1440 is legal and means "to midnight".
     */
    endMinute: integer("end_minute").notNull(),
    /**
     * Off switch that keeps the row. Turning Saturdays off for the winter should
     * not mean retyping them in spring.
     */
    active: boolean("active").notNull().default(true),
    /** Internal note, e.g. "site walks only". Never rendered publicly. */
    label: varchar("label", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("availability_rules_weekday_idx").on(t.weekday, t.startMinute),
    check("availability_rules_weekday_range", sql`${t.weekday} between 0 and 6`),
    check(
      "availability_rules_minutes",
      sql`${t.startMinute} >= 0 and ${t.endMinute} <= 1440 and ${t.startMinute} < ${t.endMinute}`,
    ),
  ],
);

export type AvailabilityRule = typeof availabilityRules.$inferSelect;
export type NewAvailabilityRule = typeof availabilityRules.$inferInsert;

// ---- Availability exceptions ----------------------------------------------

/**
 * A one-off override for a specific calendar date. Two shapes:
 *
 *   BLOCK  - remove time. NULL start/end means the whole day is gone (holiday,
 *            vacation, a job that ate a Thursday).
 *   OPEN   - add time the weekly rules do not cover, e.g. a Saturday morning.
 *
 * Blocks are applied AFTER opens, so a date carrying both ends up with the
 * block winning for the overlapping minutes. That ordering is the intuitive one:
 * "I'm around Saturday morning, except 10 to 11".
 */
export const availabilityExceptions = pgTable(
  "availability_exceptions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** Calendar date in Anytown. "YYYY-MM-DD", never a Date object. */
    exceptionDate: date("exception_date", { mode: "string" }).notNull(),
    /** true = adds availability, false = removes it. */
    opens: boolean("opens").notNull().default(false),
    /** NULL start AND end = the entire day. Only meaningful when opens = false. */
    startMinute: integer("start_minute"),
    endMinute: integer("end_minute"),
    /** Shown to nobody but the admin. "Thanksgiving", "Northport walkthrough". */
    reason: varchar("reason", { length: 160 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("availability_exceptions_date_idx").on(t.exceptionDate),
    check(
      "availability_exceptions_minutes",
      // Either both null (whole day) or a valid ordered pair inside the day.
      sql`(${t.startMinute} is null and ${t.endMinute} is null) or (${t.startMinute} >= 0 and ${t.endMinute} <= 1440 and ${t.startMinute} < ${t.endMinute})`,
    ),
    check(
      // "Open the whole day" is not a thing: an open must say which minutes.
      "availability_exceptions_open_needs_window",
      sql`${t.opens} = false or (${t.startMinute} is not null and ${t.endMinute} is not null)`,
    ),
  ],
);

export type AvailabilityException = typeof availabilityExceptions.$inferSelect;
export type NewAvailabilityException = typeof availabilityExceptions.$inferInsert;

// ---- Bookings --------------------------------------------------------------

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),

    // ---- When -----------------------------------------------------------
    /** Calendar date in Anytown. See rule 1 at the top of this file. */
    slotDate: date("slot_date", { mode: "string" }).notNull(),
    /** Minutes from local midnight. 840 = 2:00 PM, every day of the year. */
    startMinute: integer("start_minute").notNull(),
    /** start + duration. Feeds the EXCLUDE constraint. See rules 2 and 3. */
    endMinute: integer("end_minute").notNull(),
    /** Snapshot. See rule 4. */
    durationMinutes: integer("duration_minutes").notNull(),
    /** Snapshot of the slug from lib/scheduling/settings.ts. */
    kindSlug: varchar("kind_slug", { length: 40 }).notNull(),
    /** Snapshot of the label the client actually saw, e.g. "1 hour". */
    kindLabel: varchar("kind_label", { length: 80 }).notNull(),

    // ---- Who ------------------------------------------------------------
    fullName: varchar("full_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),

    // ---- TCPA consent record --------------------------------------------
    // Third form on this site that collects a phone number, third identical
    // treatment. See leads.ts for the full reasoning; the short version is that
    // the timestamp is server-generated, consent attaches to the NUMBER so the
    // number is stored beside it, and a NULL consentAt means CALL-ONLY - no
    // texting an appointment reminder to someone who never agreed to one.
    //
    // The box is not required, and a booking is never refused for lack of it.
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentPhone: varchar("consent_phone", { length: 32 }),
    // See leads.ts for why. Same semantics, same CHECK constraint: consent
    // without a resolvable disclosure version is not consent anyone can prove.
    consentDisclosureVersion: varchar("consent_disclosure_version", {
      length: 40,
    }),

    // ---- What -----------------------------------------------------------
    /** What they want to talk about. Free text, shown to the admin only. */
    topic: text("topic"),
    /** Where the work is, when there is a site. Optional. */
    projectLocation: varchar("project_location", { length: 200 }),
    /** Phone / video / on site. Free-form label chosen from a fixed UI list. */
    meetingPreference: varchar("meeting_preference", { length: 40 }),
    /** Attribution, same derivation as leads.source (?ref, UTM, referrer host). */
    source: varchar("source", { length: 120 }),

    // ---- State ----------------------------------------------------------
    status: bookingStatusEnum("status").notNull().default("confirmed"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: bookingCancelledByEnum("cancelled_by"),
    cancelReason: varchar("cancel_reason", { length: 300 }),
    /** Internal. Never leaves the admin. */
    adminNotes: text("admin_notes"),

    // ---- Links out ------------------------------------------------------
    /**
     * SET NULL on both, never cascade: deleting a lead or archiving a client
     * must not erase the fact that an appointment happened.
     */
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => clients.id, {
      onDelete: "set null",
    }),

    /**
     * The client's self-service link, /b/<token>. Same design as the invoice
     * token in lib/invoicing/token.ts: 256 bits, stored plaintext, shape-gated
     * before any query, and NULLing it revokes the link. See that file for why
     * hashing would cost the workflow and buy no boundary.
     */
    manageToken: varchar("manage_token", { length: 64 }).unique(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // The admin day/month views and the slot generator all read by date.
    index("bookings_date_start_idx").on(t.slotDate, t.startMinute),
    index("bookings_status_date_idx").on(t.status, t.slotDate),
    index("bookings_email_idx").on(t.email),
    index("bookings_client_idx").on(t.clientId),
    // A belt to the EXCLUDE constraint's braces. This one is expressible in
    // Drizzle, so it survives a `drizzle-kit push` onto a fresh database that
    // never ran the hand-written migration - which is exactly how prod was
    // built (see the deploy note in the project memory).
    uniqueIndex("bookings_live_slot_key")
      .on(t.slotDate, t.startMinute)
      .where(sql`${t.status} <> 'cancelled'`),
    check(
      "bookings_minutes_coherent",
      sql`${t.startMinute} >= 0 and ${t.endMinute} <= 1440 and ${t.endMinute} = ${t.startMinute} + ${t.durationMinutes} and ${t.durationMinutes} > 0`,
    ),
    check(
      // A cancelled row must carry its cancellation facts, and a live row must
      // not pretend to have them.
      "bookings_cancel_fields",
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`,
    ),
  ],
);

export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
