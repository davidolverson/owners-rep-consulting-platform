import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { clients, engagements } from "./invoicing";

/**
 * Executed engagement agreements.
 *
 * the state e-signature statute (UETA) already settles the easy half: an electronic record or
 * signature "may not be denied legal effect or enforceability solely because it
 * is in electronic form", and where the law requires a writing or a signature,
 * the electronic form satisfies it. So e-signature is not the problem.
 *
 * The problem is that enforceability presumes you can show WHAT was signed, BY
 * WHOM, and WHEN - two years later, to somebody who disputes it. A row pointing
 * at a template that has since been edited proves nothing at all. That is the
 * same defect as an editable TCPA disclosure, and it gets the same treatment:
 * the exact rendered text is SNAPSHOTTED onto the row at execution, hashed, and
 * then made immutable by a database trigger.
 *
 * NOTHING IS EXECUTABLE YET. The contracting party is unresolved (`U3`, no business-registry
 * assumed-name filing evidenced) and every template ships with
 * `contractingPartyResolved: false`. `canExecute()` refuses. This table exists
 * so the architecture is finished and tested before the name arrives, not so
 * agreements can be signed today.
 */
export const agreements = pgTable(
  "agreements",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),

    /**
     * RESTRICT on both. An agreement is the record of what a specific client
     * agreed to for a specific engagement; deleting either out from under it
     * must be a loud error, not a dangling contract.
     */
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "restrict" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),

    /** Resolves through lib/agreements/templates.ts. Append-only, hash-pinned there. */
    templateVersion: varchar("template_version", { length: 40 }).notNull(),

    /**
     * THE EXACT TEXT, as rendered and shown at execution - not a reference to
     * one. A reference is only as good as the thing it points at, and the whole
     * point is that the thing it points at must never need to be trusted.
     *
     * Null until executed. Immutable once `executed_at` is set: the
     * `agreements_no_mutation_after_execution` trigger rejects any UPDATE that
     * would change it.
     */
    executedBodySnapshot: text("executed_body_snapshot"),
    /** SHA-256 of the snapshot. Lets a third party verify the text was not altered. */
    executedBodySha256: varchar("executed_body_sha256", { length: 64 }),

    /** The date the agreement takes effect. A calendar fact, so `date`, not a timestamp. */
    effectiveDate: date("effective_date", { mode: "string" }).notNull(),

    /** Null means DRAFT. Non-null means executed, and the row freezes. */
    executedAt: timestamp("executed_at", { withTimezone: true }),

    // ---- Signature evidence ------------------------------------------------
    // Who signed, and what we can show about the act of signing. Collected only
    // at execution; all null on a draft.
    signatoryName: varchar("signatory_name", { length: 160 }),
    signatoryEmail: varchar("signatory_email", { length: 255 }),
    /**
     * How the signature was captured, in words - "typed name in the web form",
     * "countersigned PDF returned by email". Free text for the same reason
     * `revocation_method` is: the real world produces forms nobody enumerated.
     */
    signatureMethod: text("signature_method"),
    signatureIp: varchar("signature_ip", { length: 64 }),
    signatureUserAgent: text("signature_user_agent"),

    // ---- Commercial snapshot -----------------------------------------------
    /**
     * THE RATE THIS AGREEMENT BINDS, copied from the engagement at execution.
     *
     * Not a reference to `engagements.hourly_rate_cents`, and emphatically not
     * a global constant. REVIEW-NOTE: the live published-rate record governs
     * NEW public pricing and NEW-engagement defaults, "each accepted engagement
     * snapshots its exact rate", and existing engagements retain theirs. If
     * this column were a join, raising the published rate would silently
     * restate every signed agreement - documents clients already hold.
     */
    hourlyRateCentsSnapshot: integer("hourly_rate_cents_snapshot"),
    /**
     * Basis points, snapshotted the same way. DEFAULTS TO ZERO everywhere it is
     * created: REVIEW-NOTE permits markup only where the signed engagement
     * explicitly authorises an exact rate, and no markup revenue may be
     * assumed.
     */
    expenseMarkupBpsSnapshot: integer("expense_markup_bps_snapshot"),
    termsNetDaysSnapshot: integer("terms_net_days_snapshot"),

    // ---- Retrieval and supersession ----------------------------------------
    /**
     * Opaque token for the retrieval path, so a client can be handed back the
     * exact text they signed without an account. Unique; nullable so a draft
     * has none.
     */
    retrievalToken: varchar("retrieval_token", { length: 64 }),

    /**
     * Supersession, not mutation. A replacement agreement is a NEW row that
     * this one points at. The superseded row keeps its own executed text
     * forever - what was agreed in March is still what was agreed in March,
     * whatever replaced it in June.
     */
    supersededByAgreementId: uuid("superseded_by_agreement_id"),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),

    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("agreements_engagement_idx").on(t.engagementId),
    index("agreements_client_idx").on(t.clientId),
    uniqueIndex("agreements_retrieval_token_key")
      .on(t.retrievalToken)
      .where(sql`${t.retrievalToken} is not null`),

    /**
     * EXECUTION IS ALL-OR-NOTHING.
     *
     * An executed agreement that cannot say what text was signed, by whom, or
     * at what price is not an agreement - it is a row that looks like one. The
     * database refuses to hold that shape rather than trusting every future
     * write path to remember.
     */
    check(
      "agreements_executed_is_complete",
      sql`${t.executedAt} is null or (
        ${t.executedBodySnapshot} is not null
        and ${t.executedBodySha256} is not null
        and ${t.signatoryName} is not null
        and ${t.signatureMethod} is not null
        and ${t.hourlyRateCentsSnapshot} is not null
        and ${t.expenseMarkupBpsSnapshot} is not null
        and ${t.termsNetDaysSnapshot} is not null
      )`,
    ),

    /** A draft holds no signature evidence. Half-filled evidence is worse than none. */
    check(
      "agreements_draft_has_no_signature",
      sql`${t.executedAt} is not null or (
        ${t.executedBodySnapshot} is null
        and ${t.executedBodySha256} is null
        and ${t.signatoryName} is null
        and ${t.signatureMethod} is null
      )`,
    ),

    /** Money is never negative; markup is a basis-point fraction of a whole. */
    check(
      "agreements_snapshot_amounts_sane",
      sql`(${t.hourlyRateCentsSnapshot} is null or ${t.hourlyRateCentsSnapshot} >= 0)
        and (${t.expenseMarkupBpsSnapshot} is null or (${t.expenseMarkupBpsSnapshot} >= 0 and ${t.expenseMarkupBpsSnapshot} <= 10000))
        and (${t.termsNetDaysSnapshot} is null or ${t.termsNetDaysSnapshot} >= 0)`,
    ),

    /**
     * Supersession is a pair. One half set alone is a corrupt trail, and an
     * agreement cannot supersede itself - which is what a careless "replace"
     * implementation writes.
     */
    check(
      "agreements_supersession_is_coherent",
      sql`(${t.supersededByAgreementId} is null) = (${t.supersededAt} is null)
        and (${t.supersededByAgreementId} is null or ${t.supersededByAgreementId} <> ${t.id})`,
    ),

    /** Voiding needs a reason. "Void" with no stated cause is an unanswerable question later. */
    check(
      "agreements_void_has_reason",
      sql`(${t.voidedAt} is null) = (${t.voidReason} is null)`,
    ),

    /** A 64-hex digest or nothing. Catches a truncated or mis-encoded hash on write. */
    check(
      "agreements_sha256_is_hex",
      sql`${t.executedBodySha256} is null or ${t.executedBodySha256} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

export type Agreement = typeof agreements.$inferSelect;
export type NewAgreement = typeof agreements.$inferInsert;
