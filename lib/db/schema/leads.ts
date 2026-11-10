import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const serviceTypeEnum = pgEnum("service_type", [
  "kitchen_remodel",
  "bath_remodel",
  "full_renovation",
  "addition",
  "exterior",
  "investor_flip",
  "other",
]);

export const preferredTimelineEnum = pgEnum("preferred_timeline", [
  "asap",
  "within_30_days",
  "within_90_days",
  "flexible",
]);

/**
 * LEGACY REMODEL PIPELINE. Do not use for consulting work.
 *
 * "quoted", "won" and "lost" are a remodel sales funnel: you quote a job, you
 * win or lose it. A consulting practice that bills by the hour never quotes,
 * and its real decisions - waitlist, decline, refer, ask for more information -
 * have nowhere to live here. Manual verification recorded that as
 * MANVER-F-002 against REVIEW-NOTE and REVIEW-NOTE.
 *
 * This enum stays because remodel rows carried these values honestly and
 * rewriting history would be worse than keeping a retired vocabulary. New
 * consulting decisions go to consultingLeadStatusEnum below.
 */
export const leadStatusEnum = pgEnum("lead_status", [
  "new",
  "contacted",
  "quoted",
  "won",
  "lost",
]);

/**
 * The consulting lifecycle, from REVIEW-NOTE and REVIEW-NOTE.
 *
 * Each value is a decision somebody made and can be held to:
 *
 *  new                  - arrived, nobody has looked yet
 *  information_required - cannot be dispositioned until the prospect answers
 *  accepted             - taken on; becomes a Client and an engagement
 *  waitlisted           - viable, but capacity says not now
 *  declined             - not taking it, deliberately
 *  referred             - sent to someone else, with the prospect's agreement
 *  closed               - finished or withdrawn, no further action
 *
 * The point is that capacity states are EXPLICIT. A lead nobody has decided
 * about looks different from one deliberately parked, which is the whole
 * reason REVIEW-NOTE exists.
 */
export const consultingLeadStatusEnum = pgEnum("consulting_lead_status", [
  "new",
  "information_required",
  "accepted",
  "waitlisted",
  "declined",
  "referred",
  "closed",
]);

export const budgetRangeEnum = pgEnum("budget_range", [
  "under_5k",
  "5k_25k",
  "25k_100k",
  "100k_plus",
  "not_sure",
]);

// ---- Second business line: hourly consulting / owner's representation ------
//
// One lead table, two business lines. A consulting inquiry is still a lead
// about a building, so it reuses every guarantee the remodel form already has
// (pre-hydration action guard, TCPA consent record, honeypot, min-fill-time,
// rate limit). Only the extra qualifying answers are new, and every one of them
// is NULLABLE: rows written before this migration, and the remodel form which
// never sets them, must keep working untouched.
//
// `service_type` is deliberately NOT extended. lib/services.ts and the
// service_type enum are kept in sync by tests/services.test.ts, and consulting
// is not a sixth remodel scope - it is a different way of buying the same
// expertise. The consulting form still asks which scope the engagement is
// about, so service_type keeps its meaning on both kinds of row.

/**
 * Which business line the lead came in through. NULL = legacy row = remodel.
 *
 * `network` (2026-08-20) is the third value and it is NOT a third kind of
 * construction enquiry. It is somebody asking about one of the connected
 * destinations (see lib/network.ts) - and it must never be read, exported, or emailed as a
 * consulting lead. Every display surface branches on all three, plus NULL.
 *
 * ⛔ NOTHING IN THE SAME MIGRATION MAY CAST A LITERAL TO THIS NEW VALUE.
 * Postgres rejects `ALTER TYPE ... ADD VALUE` alongside any expression that
 * resolves the new label, with `55P04 unsafe use of new value`, and drizzle's
 * migrator applies EVERY pending file in ONE transaction - so splitting the
 * statements across two files does not help, which was measured, not assumed.
 * The CHECK constraints below therefore compare `lead_kind::text`, casting the
 * COLUMN to text instead of the LITERAL to the enum. A future migration that
 * wants to write or match `'network'` as an enum value must ship in a
 * separately applied batch.
 */
export const leadKindEnum = pgEnum("lead_kind", [
  "remodel",
  "consulting",
  "network",
]);

/**
 * What a network visitor is actually asking for.
 *
 * BUSINESS_SCOPE requires the "Ask Alex" path to say which of the three it
 * is, because they are three different promises: information can be sent, an
 * introduction depends on somebody else agreeing to take it, and consulting is
 * a paid engagement with this practice. Collapsing them into one "contact"
 * blob is how an introduction gets implied that nobody agreed to.
 */
export const networkRequestTypeEnum = pgEnum("network_request_type", [
  "information",
  "introduction",
  "consulting",
]);

/** Which consulting product they want. Mirrors ConsultingSlug in lib/consulting.ts. */
export const consultingEngagementEnum = pgEnum("consulting_engagement", [
  "consultation",
  "coaching",
  "project_management",
  "not_sure",
]);

/** Who is asking. Drives how Alex opens the call. */
export const clientRoleEnum = pgEnum("client_role", [
  "homeowner",
  "investor",
  "builder",
  "agent",
  "other",
]);

/**
 * Size of the project the engagement is about - NOT a fee budget.
 *
 * Consulting is billed hourly, so "what is your budget" is the wrong question:
 * the useful signal is how big the thing is that Alex would be representing
 * the owner on. `estimated_budget` stays NOT NULL and is mirrored from this via
 * `budgetFromProjectValueBand()` in lib/leads-display.ts, so the six existing
 * display call sites keep rendering a budget for every row.
 */
export const projectValueBandEnum = pgEnum("project_value_band", [
  "under_25k",
  "25k_100k",
  "100k_500k",
  "500k_plus",
  "not_sure",
]);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    serviceType: serviceTypeEnum("service_type").notNull(),
    projectLocation: varchar("project_location", { length: 200 }).notNull(),
    projectDetails: text("project_details").notNull(),
    estimatedBudget: budgetRangeEnum("estimated_budget").notNull(),
    preferredTimeline: preferredTimelineEnum("preferred_timeline").notNull(),
    status: leadStatusEnum("status").notNull().default("new"),

    /**
     * The consulting disposition. NULL on remodel rows, which is how the two
     * models stay separate instead of one being reinterpreted as the other.
     *
     * Nullable rather than defaulted so that "this is a consulting lead nobody
     * has classified" is distinguishable from "this is not a consulting lead".
     */
    consultingStatus: consultingLeadStatusEnum("consulting_status"),
    /**
     * Who last moved the consulting disposition, and when.
     *
     * A disposition is a decision with a person behind it - REVIEW-NOTE asks
     * that no silent substitution of the operator occurs - so the lead carries
     * the last decider. The email is copied in at write time so the record
     * still reads correctly if that account is later removed.
     */
    consultingStatusAt: timestamp("consulting_status_at", {
      withTimezone: true,
    }),
    consultingStatusBy: varchar("consulting_status_by", { length: 255 }),
    // Where the lead came from: a ?ref tag (e.g. "realtor"), UTM params, or
    // referrer host. Null = direct/unknown. Drives realtor-referral attribution.
    source: varchar("source", { length: 160 }),
    // ---- TCPA consent record -------------------------------------------
    // Real columns, deliberately: a consent record buried in a JSON blob is
    // neither queryable nor usable as evidence.
    //
    // NULL consentAt means nobody ticked the box, so the number is CALL-ONLY —
    // a human may return the call, but it must never be texted or autodialled.
    // The timestamp is always generated server-side; a browser clock is not
    // evidence.
    //
    // Consent attaches to the NUMBER, not the person, so the number the tick
    // was given for is stored beside the timestamp. If `phone` is later
    // corrected it stops matching `consentPhone`, and the row correctly reads
    // as unconsented instead of inheriting permission for a number nobody
    // agreed to. Use `hasPhoneConsent()` in lib/leads-display.ts — never read
    // consentAt on its own.
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentPhone: varchar("consent_phone", { length: 32 }),
    // WHICH WORDING they agreed to. 47 CFR 64.1200(f)(9)(i) makes consent an
    // agreement to a specific disclosure, so a consent record that cannot name
    // the text it was given against proves nothing. The version key resolves
    // through lib/consent/disclosures.ts, where bodies are append-only and
    // hash-pinned; without it, editing the disclosure silently rewrote the
    // meaning of every row already stored.
    //
    // Nullable because an unticked box stores no consent at all. The pairing is
    // enforced by a CHECK constraint, not by hope: consent_at set with this
    // NULL is rejected by the database.
    consentDisclosureVersion: varchar("consent_disclosure_version", {
      length: 40,
    }),
    // ---- Consulting intake (nullable, additive) ------------------------
    // All four are NULL on every remodel lead and on every row written before
    // 2026-08-04. Read `leadKind` as "consulting" only when it is exactly that
    // string; NULL means remodel, which is the safe reading for a row that
    // predates the second business line.
    leadKind: leadKindEnum("lead_kind"),
    consultingEngagement: consultingEngagementEnum("consulting_engagement"),
    clientRole: clientRoleEnum("client_role"),
    projectValueBand: projectValueBandEnum("project_value_band"),
    // ---- Network intake (nullable, additive) ---------------------------
    //
    // Set on `lead_kind = 'network'` rows and on nothing else - the CHECK
    // constraints below make that a database rule rather than a convention,
    // because the failure mode is a network enquiry that reads as a
    // construction job on the six surfaces that render a lead.
    //
    // The key is the STABLE network_entries.key, not the destination's title.
    // No foreign key: an entry may be retired from the CMS, and a lead that
    // already arrived is a business record that must not be deleted with it.
    // Publication is validated at submit time instead - see
    // lib/actions/submit-lead.ts.
    networkInterestKey: varchar("network_interest_key", { length: 64 }),
    networkRequestType: networkRequestTypeEnum("network_request_type"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("leads_status_created_idx").on(t.status, t.createdAt.desc()),
    index("leads_created_at_idx").on(t.createdAt.desc()),
    // "Which rows may we lawfully text" is the query that gets run before any
    // SMS campaign. Partial, because the consented rows are the small side.
    index("leads_consent_at_idx")
      .on(t.consentAt)
      .where(sql`${t.consentAt} is not null`),
    // "Show me the consulting inquiries" is a filter Alex will run every time
    // he opens the admin. Partial, because consulting rows are the small side
    // and every legacy row is NULL here.
    index("leads_lead_kind_created_idx")
      .on(t.leadKind, t.createdAt.desc())
      .where(sql`${t.leadKind} is not null`),
    // "Which destination is producing enquiries" - the network equivalent of
    // the filter above, and partial for the same reason.
    index("leads_network_interest_created_idx")
      .on(t.networkInterestKey, t.createdAt.desc())
      .where(sql`${t.networkInterestKey} is not null`),
    /**
     * The network columns belong to network rows, both ways round.
     *
     * Written as CASE rather than `(a) = (b)` on purpose: `lead_kind` is
     * NULL on every pre-2026-08-04 row, `NULL = 'network'` is NULL, and a
     * CHECK passes on NULL. That would have left the legacy back catalogue
     * free to carry network columns with nothing failing. CASE sends NULL to
     * the ELSE arm, where the columns are required to be absent.
     *
     * The `::text` cast is the enum-safety rule from leadKindEnum above, not a
     * style choice: without it this constraint cannot be created in the same
     * migration batch that adds the label.
     */
    check(
      "leads_network_key_matches_kind",
      sql`case when ${t.leadKind}::text = 'network' then ${t.networkInterestKey} is not null else ${t.networkInterestKey} is null end`,
    ),
    check(
      "leads_network_request_type_matches_kind",
      sql`case when ${t.leadKind}::text = 'network' then ${t.networkRequestType} is not null else ${t.networkRequestType} is null end`,
    ),
  ],
);

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;

/**
 * Optional site photos attached to a lead at intake.
 *
 * Photos are downscaled client-side (longest edge ~1600px, JPEG) before upload,
 * so each is typically well under ~500KB. At Phase-1 lead volume we store the
 * bytes as base64 text right in Postgres rather than standing up object storage
 * — self-contained, no new infra/env. Revisit if volume grows.
 */
export const leadAttachments = pgTable(
  "lead_attachments",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    filename: varchar("filename", { length: 255 }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    byteSize: integer("byte_size").notNull(),
    dataBase64: text("data_base64").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("lead_attachments_lead_idx").on(t.leadId)],
);

export type LeadAttachment = typeof leadAttachments.$inferSelect;
export type NewLeadAttachment = typeof leadAttachments.$inferInsert;
