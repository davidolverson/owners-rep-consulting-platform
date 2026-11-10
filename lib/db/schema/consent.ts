import { sql } from "drizzle-orm";
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Consent evidence: revocation and suppression.
 *
 * The consent side of this lives on the record that collected it (a lead, a
 * client, a booking), because consent is given in the context of a specific
 * submission. Revocation is the opposite shape: it arrives OUT OF BAND - a
 * text, an email, a phone call, someone telling Alex at a site visit - and it
 * applies to a NUMBER, across every record that number appears on. Storing a
 * revocation as a flag on a lead row would mean a revocation given by text
 * never reached the client row holding the same number.
 *
 * So suppression is its own table, keyed by the number.
 */

/**
 * How the revocation reached us. Deliberately about the CHANNEL, not the words.
 *
 * 47 CFR § 64.1200(a)(10) lets a called party revoke "using any reasonable
 * method to clearly express a desire not to receive further calls or text
 * messages". `stop`, `quit`, `end`, `revoke`, `opt out`, `cancel` and
 * `unsubscribe` must be honoured AUTOMATICALLY - they are a floor, not a
 * definition. An enum of those keywords would have quietly encoded the
 * non-compliant reading, so the keyword (or the sentence, or "he told me on
 * site") goes in the free-text `revocationMethod` and this enum only records
 * where it came in.
 */
export const revocationSourceEnum = pgEnum("revocation_source", [
  "sms_keyword",
  "sms_freeform",
  "email",
  "phone_call",
  "web_form",
  "operator_entry",
  "other",
]);

export const phoneSuppressions = pgTable(
  "phone_suppressions",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()::text`),

    /**
     * The number, normalised to digits only, which is what everything compares
     * on. Stored separately from `phoneAsGiven` because "(555) 555-0100" and
     * "555-555-0100" are the same number and a suppression that only matched
     * the punctuation it arrived with would be a suppression in name only.
     */
    phoneNormalised: varchar("phone_normalised", { length: 32 }).notNull(),

    /** Exactly as it was received, kept because evidence should not be lossy. */
    phoneAsGiven: varchar("phone_as_given", { length: 64 }).notNull(),

    /**
     * When the request was RECEIVED, not when it was processed. The regulation
     * runs its deadline from receipt, so recording the processing time would
     * measure the wrong thing - and would flatter us by exactly the delay we
     * would want to detect.
     */
    revokedAt: timestamp("revoked_at", { withTimezone: true }).notNull(),

    revocationSource: revocationSourceEnum("revocation_source").notNull(),

    /**
     * Free text on purpose. The keyword if there was one, otherwise the actual
     * words. A revocation is valid whether or not it used a magic word, so this
     * column must be able to hold "please stop contacting me about this" and
     * "asked me to take him off the list" alike.
     */
    revocationMethod: text("revocation_method").notNull(),

    /** The raw inbound message where one exists. Null for a verbal request. */
    evidence: text("evidence"),

    /**
     * Set ONLY when the same person later gives fresh consent. Revocation is
     * definitive under § 64.1200(a)(10), so a suppression is never deleted and
     * never silently overwritten by a later consent write: re-consent is a new
     * affirmative act, and this column records that it happened without
     * destroying the record that it had been revoked first.
     *
     * A row with this set is still readable as "this number was once revoked",
     * which is the point.
     */
    supersededByConsentAt: timestamp("superseded_by_consent_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    /**
     * One live suppression per number. A partial unique index rather than a
     * plain one: once superseded by re-consent, that number may be suppressed
     * again later, and the history of both must survive.
     */
    uniqueIndex("phone_suppressions_active_number_idx")
      .on(t.phoneNormalised)
      .where(sql`${t.supersededByConsentAt} is null`),
    index("phone_suppressions_revoked_at_idx").on(t.revokedAt),
  ],
);

export type PhoneSuppression = typeof phoneSuppressions.$inferSelect;
export type NewPhoneSuppression = typeof phoneSuppressions.$inferInsert;

/**
 * ⛔ APPEND-ONLY CONSENT HISTORY. Fixes CONSENT-001
 * (REVIEW-NOTE).
 *
 * WHY THIS TABLE EXISTS
 * Consent lived only as three denormalised columns on the record that collected
 * it. Editing a client's phone number - a typo fix, adding an extension, adding
 * a "+1" - NULLed all three, and there was no history anywhere. The ONLY record
 * that a person gave prior express written consent, when, for which number, and
 * under which disclosure wording, was destroyed by an unrelated edit. If a
 * message sent during the consented period were later disputed, the defence
 * evidence no longer existed.
 *
 * WHY NOT SIMPLY "NEVER NULL THE COLUMNS"
 * Because the same code path handles the box being UNTICKED on an unchanged
 * number, which is a REVOCATION. Preserving the timestamp there would leave a
 * revoked record reading as consented. Trading lost evidence for phantom
 * consent is the wrong direction: losing a defence is bad, asserting a consent
 * that was withdrawn is worse.
 *
 * So the denormalised columns keep their exact current meaning - they are the
 * CURRENT state and may legitimately go back to NULL - and every transition is
 * additionally appended here, where nothing can remove it.
 *
 * IMMUTABILITY IS ENFORCED BY TRIGGER, NOT BY CONVENTION. Drizzle cannot write
 * a trigger, so `0016`'s UPDATE/DELETE guards are hand-appended SQL in the
 * migration file, exactly like the agreement immutability rules in `0012`.
 * Regenerating that migration silently discards them and every test stays
 * green, which is why `tests/migration-integrity.test.ts` reads the shipped
 * bytes.
 *
 * 47 CFR § 64.1200(f)(9) makes consent an agreement to SPECIFIC WORDS, which is
 * why the disclosure version travels on every row rather than being looked up
 * from "current" at read time.
 */
export const consentEvents = pgTable(
  "consent_events",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`gen_random_uuid()`),

    /** `client` | `lead` | `booking`. Varchar + CHECK rather than a pg enum:
     *  adding an enum value cannot be used in the same transaction that adds
     *  it, a trap already recorded against migration 0014. */
    subjectType: varchar("subject_type", { length: 16 }).notNull(),
    subjectId: varchar("subject_id", { length: 36 }).notNull(),

    /** `given` | `withdrawn` | `carried_forward`. */
    action: varchar("action", { length: 24 }).notNull(),

    /** The number the act concerned. Null only when there was none. */
    phone: varchar("phone", { length: 32 }),
    /** The moment consented. Null for `withdrawn`. */
    consentAt: timestamp("consent_at", { withTimezone: true }),
    /** The exact wording agreed to. Null for `withdrawn`. */
    disclosureVersion: varchar("disclosure_version", { length: 64 }),

    /** Who caused it: an admin email, or `public-form` for a self-service act. */
    actor: varchar("actor", { length: 320 }).notNull(),
    note: text("note"),

    /** Server clock. Never caller-supplied - a browser clock is not evidence. */
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("consent_events_subject_idx").on(t.subjectType, t.subjectId, t.recordedAt),
    index("consent_events_phone_idx").on(t.phone),
  ],
);

export type ConsentEvent = typeof consentEvents.$inferSelect;
export type NewConsentEvent = typeof consentEvents.$inferInsert;
