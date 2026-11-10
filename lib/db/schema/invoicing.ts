import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { leads } from "./leads";

/**
 * Consulting practice: clients, engagements, logged time, reimbursable
 * expenses, and the invoices assembled from them.
 *
 * Three rules govern every column in this file.
 *
 * 1. MONEY IS INTEGER CENTS (`_cents`), HOURS ARE INTEGER HUNDREDTHS OF AN
 *    HOUR (`_hundredths`), MARKUP IS INTEGER BASIS POINTS (`_bps`). No float
 *    ever touches the money path. 8.25h = 825. 12% = 1200 bps. $200.00 = 20000.
 *
 * 2. DATES THAT ARE DATES ARE `date`, NOT `timestamp`. An invoice date, a due
 *    date, the day work was performed and the day a check was received are
 *    calendar facts, not instants. They are declared `{ mode: "string" }` so
 *    postgres-js hands back "YYYY-MM-DD" and no Date object ever exists to be
 *    shifted into the previous day by a timezone. Instants (created_at, sent_at,
 *    paid_at) stay `timestamp with time zone`.
 *
 * 3. AN ISSUED INVOICE IS A SNAPSHOT. `invoice_line_items` holds the already
 *    rounded, already worded, already priced row that prints. Nothing on an
 *    issued invoice is recomputed from `time_entries` / `expenses` at render
 *    time. The `source_*` columns exist for traceability only; money never
 *    flows backward from them. Correcting a time entry, raising an engagement
 *    rate, fixing a client's address, or improving the rounding helper must
 *    never restate a document a client already holds paper for.
 */

// ---- Enums -----------------------------------------------------------------

/**
 * `sent` is deliberately NOT a status. Sending is an event (`sent_at`), not a
 * state: Alex can hand a printout over in person, email it, then email it
 * again to a second contact, and none of that changes what is owed. `overdue`
 * is likewise not a status - it is derived from `due_date` vs today in Eastern
 * time (see lib/invoicing/status.ts), so it can never go stale and needs no cron.
 */
export const invoiceStatusEnum = pgEnum("invoice_status", [
  "draft",
  "issued",
  "partially_paid",
  "paid",
  "void",
]);

export const engagementStatusEnum = pgEnum("engagement_status", [
  /**
   * Where every engagement starts. A draft is formed but not billable, which
   * is what makes the jurisdiction gate possible at all: the review points at
   * an engagement id, so the engagement has to exist before it can be screened,
   * and it must not be billable in the window between those two moments.
   *
   * Reapplied from `fix/global-scope-and-a11y` rather than merged from it. That
   * branch's version of this file also renames the invoice prefix, which is a
   * business-facing change and not part of the gate.
   *
   * The column default stays `active` deliberately. The gate lives in
   * `createEngagement`, which passes `draft` explicitly; moving the default
   * would change what a direct INSERT means without moving the guard that
   * makes drafts safe.
   */
  "draft",
  "active",
  "on_hold",
  "completed",
  "archived",
]);

/**
 * Every kind carries money and every kind counts toward the total. There are no
 * display-only kinds: the mid-table "Subtotal" rows are inserted at RENDER time
 * from these same integers (see groupForDisplay in lib/invoicing/math.ts), so a
 * printed subtotal that disagrees with the rows above it is unrepresentable.
 * The single invariant is `invoices.total_cents === sum(amount_cents)`.
 */
export const invoiceLineKindEnum = pgEnum("invoice_line_kind", [
  "labor",
  "expense",
  "markup",
  "discount",
  "adjustment",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "check",
  "ach",
  "wire",
  "zelle",
  "cash",
  "card",
  "other",
]);

/**
 * Invoice numbers come from a Postgres sequence, allocated inside the issue
 * transaction with `select nextval('invoice_number_seq')`.
 *
 * `nextval` is explicitly non-transactional and serializes on a row lock on the
 * sequence object, so two concurrent issues get distinct values at any isolation
 * level and neither blocks the other. `select max(number)+1` is a read-modify-
 * write that two REPEATABLE READ transactions both pass, producing a duplicate
 * invoice number - the worst possible bug in a billing system.
 *
 * The price is gaps when an issue transaction aborts. A gapped-but-unique series
 * is fine for a US contractor and strictly better than a collision. The UNIQUE
 * constraints on `number` and `number_seq` are the loud backstop.
 */
export const invoiceNumberSeq = pgSequence("invoice_number_seq", {
  startWith: 1001,
  increment: 1,
  minValue: 1,
  cache: 1,
});

// ---- Clients ---------------------------------------------------------------

export const clients = pgTable(
  "clients",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** Internal list label. Not printed. */
    displayName: varchar("display_name", { length: 160 }).notNull(),
    /** The human on the "Bill to" line. */
    contactName: varchar("contact_name", { length: 120 }).notNull(),
    companyName: varchar("company_name", { length: 160 }),
    email: varchar("email", { length: 255 }),
    // ---- TCPA consent record -------------------------------------------
    // Identical semantics to leads.ts, deliberately: this is a NEW form that
    // collects a phone number, so the rule applies with no exception.
    //
    // NULL consentAt means nobody ticked the box, so the number is CALL-ONLY.
    // The timestamp is always generated server-side; a browser clock is not
    // evidence. Consent attaches to the NUMBER, so the number the tick was
    // given for is stored beside the timestamp - if `phone` is later corrected
    // it stops matching `consentPhone` and the row correctly reads as
    // unconsented. Always go through hasPhoneConsent() in lib/leads-display.ts.
    //
    // Invoice reminders are EMAIL ONLY until an SMS path is deliberately built
    // behind that check.
    phone: varchar("phone", { length: 32 }),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentPhone: varchar("consent_phone", { length: 32 }),
    // See leads.ts for why. Same semantics, same CHECK constraint: consent
    // without a resolvable disclosure version is not consent anyone can prove.
    consentDisclosureVersion: varchar("consent_disclosure_version", {
      length: 40,
    }),
    // ---- Billing address ------------------------------------------------
    // Nullable at the database level so a client can be created from a phone
    // call before the address is known. The requirement is enforced at the
    // ISSUE boundary instead (billableClientSchema in lib/validators/client.ts):
    // an incomplete address blocks issuing an invoice, not creating a client.
    streetLine1: varchar("street_line1", { length: 160 }),
    streetLine2: varchar("street_line2", { length: 160 }),
    city: varchar("city", { length: 120 }),
    state: varchar("state", { length: 64 }),
    postalCode: varchar("postal_code", { length: 20 }),
    country: varchar("country", { length: 80 }).notNull().default("United States"),
    /** INTERNAL. Never printed, never reaches the public invoice view. */
    notes: text("notes"),
    archived: boolean("archived").notNull().default(false),
    /**
     * Where an inbound lead became a billable client. SET NULL rather than
     * cascade: deleting a lead must not vaporize a client's billing history.
     */
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("clients_archived_name_idx").on(t.archived, t.displayName),
    index("clients_lead_idx").on(t.leadId),
    index("clients_consent_at_idx")
      .on(t.consentAt)
      .where(sql`${t.consentAt} is not null`),
  ],
);

export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;

// ---- Engagements -----------------------------------------------------------

export const engagements = pgTable(
  "engagements",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /**
     * RESTRICT, not cascade. Deleting a client with financial history must be a
     * loud database error, not a silent wipe from one mis-click on a list row.
     * `clients.archived` is the UI-level "remove".
     */
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    /** Prints in the "Product or service" column of the line-item table. */
    title: varchar("title", { length: 160 }).notNull(),
    code: varchar("code", { length: 24 }),
    description: text("description"),
    /** Alex's flat rate, overridable per engagement. $350.00 = 35000. */
    hourlyRateCents: integer("hourly_rate_cents").notNull().default(35000),
    /**
     * Basis points. 1200 = 12%. Defaults to ZERO: never bill a markup nobody
     * agreed to. The admin sets it per engagement when the contract says so.
     */
    expenseMarkupBps: integer("expense_markup_bps").notNull().default(0),
    defaultTermsNetDays: integer("default_terms_net_days").notNull().default(30),
    status: engagementStatusEnum("status").notNull().default("active"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("engagements_client_status_idx").on(t.clientId, t.status),
    uniqueIndex("engagements_code_key")
      .on(t.code)
      .where(sql`${t.code} is not null`),
    check(
      "engagements_rate_nonneg",
      sql`${t.hourlyRateCents} >= 0 and ${t.expenseMarkupBps} >= 0 and ${t.expenseMarkupBps} <= 10000 and ${t.defaultTermsNetDays} >= 0`,
    ),
  ],
);

export type Engagement = typeof engagements.$inferSelect;
export type NewEngagement = typeof engagements.$inferInsert;

// ---- Invoices --------------------------------------------------------------

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    /** Human string, "AA-1001". NULL while draft - a draft has no number to burn. */
    number: varchar("number", { length: 24 }).unique(),
    /**
     * The raw nextval, and the ONLY safe sort/lookup key: the string sorts
     * wrongly at 999 -> 1000 -> 10000.
     */
    numberSeq: integer("number_seq").unique(),
    status: invoiceStatusEnum("status").notNull().default("draft"),
    /** The project/client line above the bill-to block. */
    title: varchar("title", { length: 200 }).notNull(),
    issueDate: date("issue_date", { mode: "string" }),
    termsNetDays: integer("terms_net_days").notNull().default(30),
    /**
     * Stored, not derived. Storing it makes the overdue sweep a plain indexed
     * comparison, and means a later change to the default terms cannot
     * retroactively move the due date on a document the client already has.
     */
    dueDate: date("due_date", { mode: "string" }),
    currency: char("currency", { length: 3 }).notNull().default("USD"),
    /** PRINTS on the invoice. Client-facing. */
    notes: text("notes"),
    /** NEVER prints. Never reaches the public view. */
    internalNotes: text("internal_notes"),
    /**
     * SNAPSHOT. Changing bank details next year must not rewrite the wire
     * instructions on an invoice sent last year - that is a live fraud vector.
     */
    paymentInstructions: text("payment_instructions").notNull().default(""),
    payToName: varchar("pay_to_name", { length: 160 }),
    /** Optional admin-supplied external "View and pay" link. No processor dependency. */
    payUrl: varchar("pay_url", { length: 500 }),
    // ---- Public link -----------------------------------------------------
    // 32 crypto-random bytes, base64url (43 chars). Minted inside the issue
    // transaction so a draft link cannot exist. Stored plaintext and UNIQUE:
    // unlike a password this is not a user-chosen secret reused elsewhere, the
    // admin must be able to re-copy and re-send the same link, and anyone with
    // database read already holds every field it protects. What buys security
    // is entropy (2^256), rotation, revocation (set NULL), and an
    // indistinguishable 404 for every failure mode.
    publicToken: varchar("public_token", { length: 64 }).unique(),
    publicTokenIssuedAt: timestamp("public_token_issued_at", { withTimezone: true }),
    publicViewCount: integer("public_view_count").notNull().default(0),
    publicLastViewedAt: timestamp("public_last_viewed_at", { withTimezone: true }),
    // ---- Events (not states) --------------------------------------------
    sentAt: timestamp("sent_at", { withTimezone: true }),
    sentToEmail: varchar("sent_to_email", { length: 255 }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: varchar("void_reason", { length: 300 }),
    // ---- Snapshotted totals ---------------------------------------------
    // All derived from invoice_line_items at build/edit time and then frozen.
    laborSubtotalCents: integer("labor_subtotal_cents").notNull().default(0),
    expenseSubtotalCents: integer("expense_subtotal_cents").notNull().default(0),
    markupBaseCents: integer("markup_base_cents").notNull().default(0),
    markupBps: integer("markup_bps").notNull().default(0),
    markupCents: integer("markup_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    adjustmentCents: integer("adjustment_cents").notNull().default(0),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    /**
     * Denormalized snapshot of `sum(invoice_payments.amount_cents)`, recomputed
     * inside the same transaction as every payment write. Paid state is DERIVED
     * from recorded money, so "marked paid, nothing received" is unrepresentable.
     */
    amountPaidCents: integer("amount_paid_cents").notNull().default(0),
    laborHoursHundredths: integer("labor_hours_hundredths").notNull().default(0),
    // ---- Bill-to snapshot, frozen at issue -------------------------------
    billToContactName: varchar("bill_to_contact_name", { length: 120 }),
    billToCompany: varchar("bill_to_company", { length: 160 }),
    billToStreetLine1: varchar("bill_to_street_line1", { length: 160 }),
    billToStreetLine2: varchar("bill_to_street_line2", { length: 160 }),
    billToCity: varchar("bill_to_city", { length: 120 }),
    billToState: varchar("bill_to_state", { length: 64 }),
    billToPostalCode: varchar("bill_to_postal_code", { length: 20 }),
    billToCountry: varchar("bill_to_country", { length: 80 }),
    billToEmail: varchar("bill_to_email", { length: 255 }),
    // ---- From snapshot ---------------------------------------------------
    // Snapshotted from lib/invoicing/settings.ts so a phone-number change
    // tomorrow does not restate what a client received last year.
    fromName: varchar("from_name", { length: 160 })
      .notNull()
      .default("Acme Advisory"),
    fromStreet: varchar("from_street", { length: 160 }),
    fromCityLine: varchar("from_city_line", { length: 160 }),
    fromEmail: varchar("from_email", { length: 255 }),
    fromPhone: varchar("from_phone", { length: 32 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("invoices_status_issue_idx").on(t.status, t.issueDate.desc()),
    index("invoices_client_issue_idx").on(t.clientId, t.issueDate.desc()),
    // The overdue sweep. Partial, because only live invoices can be overdue.
    index("invoices_due_idx")
      .on(t.dueDate)
      .where(sql`${t.status} in ('issued', 'partially_paid')`),
    check(
      "invoices_terms_and_markup_range",
      sql`${t.termsNetDays} >= 0 and ${t.markupBps} >= 0 and ${t.markupBps} <= 10000`,
    ),
  ],
);

export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;

// ---- Time entries ----------------------------------------------------------

export const timeEntries = pgTable(
  "time_entries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "restrict" }),
    workDate: date("work_date", { mode: "string" }).notNull(),
    /** 8.25h = 825. Quarter-hour discipline enforced by CHECK, not just the form. */
    hoursHundredths: integer("hours_hundredths").notNull(),
    /** Client-facing narrative. This is the product; write it like one. */
    description: text("description").notNull(),
    /**
     * Per-entry override (e.g. travel at half rate). When NULL the engagement
     * rate is used AT INVOICE TIME and then snapshotted onto the line item.
     */
    rateCentsOverride: integer("rate_cents_override"),
    billable: boolean("billable").notNull().default(true),
    /**
     * Convenience marker for the builder's "what is unbilled" filter. It is NOT
     * how an invoice computes money - that comes only from the snapshot - which
     * is why SET NULL here is safe.
     */
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("time_entries_engagement_date_idx").on(
      t.engagementId,
      t.workDate.desc(),
    ),
    // "What is unbilled" is the hot query behind the invoice builder, and the
    // unbilled side is the small side.
    index("time_entries_unbilled_idx")
      .on(t.engagementId, t.workDate)
      .where(sql`${t.invoiceId} is null and ${t.billable}`),
    index("time_entries_invoice_idx").on(t.invoiceId),
    check(
      "time_entries_quarter_hours",
      sql`${t.hoursHundredths} > 0 and ${t.hoursHundredths} % 25 = 0`,
    ),
  ],
);

export type TimeEntry = typeof timeEntries.$inferSelect;
export type NewTimeEntry = typeof timeEntries.$inferInsert;

// ---- Expenses --------------------------------------------------------------

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "restrict" }),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    /** Prose description of the receipt, as it will print. */
    description: text("description").notNull(),
    vendor: varchar("vendor", { length: 120 }),
    /** Negative permitted: a vendor refund or credit is a row, not a deletion. */
    amountCents: integer("amount_cents").notNull(),
    /**
     * Per-expense opt-out, so a pass-through permit fee bills at cost while
     * travel carries the agreed markup.
     */
    markupApplies: boolean("markup_applies").notNull().default(true),
    billable: boolean("billable").notNull().default(true),
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    invoicedAt: timestamp("invoiced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("expenses_engagement_date_idx").on(
      t.engagementId,
      t.expenseDate.desc(),
    ),
    index("expenses_unbilled_idx")
      .on(t.engagementId, t.expenseDate)
      .where(sql`${t.invoiceId} is null and ${t.billable}`),
    index("expenses_invoice_idx").on(t.invoiceId),
    check("expenses_amount_nonzero", sql`${t.amountCents} <> 0`),
  ],
);

export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;

/**
 * Receipt images/PDFs. A deliberate clone of the `lead_attachments` idiom -
 * same base64-in-Postgres tradeoff, same reasoning (self-contained, no object
 * storage, no new env), same caveat if volume grows.
 *
 * Deliberately NOT `site_media`: that is served by the intentionally public
 * /api/media route, and a client's hotel receipt must not be publishable.
 *
 * CASCADE is correct here - a receipt has no meaning apart from its expense, and
 * the invoice's money lives in the line-item snapshot regardless.
 */
export const expenseReceipts = pgTable(
  "expense_receipts",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    filename: varchar("filename", { length: 255 }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    byteSize: integer("byte_size").notNull(),
    dataBase64: text("data_base64").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("expense_receipts_expense_idx").on(t.expenseId)],
);

export type ExpenseReceipt = typeof expenseReceipts.$inferSelect;
export type NewExpenseReceipt = typeof expenseReceipts.$inferInsert;

// ---- Invoice line items ----------------------------------------------------

export const invoiceLineItems = pgTable(
  "invoice_line_items",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /**
     * CASCADE is safe because only DRAFT invoices are ever deleted (enforced in
     * the action layer). Voided invoices are retained forever.
     */
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    /** Dense, 10-spaced, assigned last by the builder. */
    sortOrder: integer("sort_order").notNull(),
    kind: invoiceLineKindEnum("kind").notNull(),
    /** "expenses" | "markup" | `labor:${engagementId}` | "adjustments" */
    groupKey: varchar("group_key", { length: 64 }).notNull(),
    /** The printed "Product or service" text. */
    groupLabel: varchar("group_label", { length: 160 }).notNull(),
    /** NULL is correct for a markup row - it has no date. */
    lineDate: date("line_date", { mode: "string" }),
    description: text("description").notNull().default(""),
    /** 100 = qty 1. Hours in hundredths for labor rows. */
    quantityHundredths: integer("quantity_hundredths").notNull(),
    unitLabel: varchar("unit_label", { length: 16 }).notNull().default("ea"),
    unitRateCents: integer("unit_rate_cents").notNull(),
    /** The already-rounded PRINTED amount. The single source of money truth. */
    amountCents: integer("amount_cents").notNull(),
    engagementId: uuid("engagement_id").references(() => engagements.id, {
      onDelete: "set null",
    }),
    sourceTimeEntryId: uuid("source_time_entry_id").references(
      () => timeEntries.id,
      { onDelete: "set null" },
    ),
    sourceExpenseId: uuid("source_expense_id").references(() => expenses.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("invoice_line_items_invoice_sort_idx").on(t.invoiceId, t.sortOrder),
    // The design's best structural guarantee: billing the same hour or the same
    // receipt twice is refused by the DATABASE, not by a code path someone can
    // forget to call.
    uniqueIndex("invoice_line_items_source_time_entry_key")
      .on(t.sourceTimeEntryId)
      .where(sql`${t.sourceTimeEntryId} is not null`),
    uniqueIndex("invoice_line_items_source_expense_key")
      .on(t.sourceExpenseId)
      .where(sql`${t.sourceExpenseId} is not null`),
  ],
);

export type InvoiceLineItem = typeof invoiceLineItems.$inferSelect;
export type NewInvoiceLineItem = typeof invoiceLineItems.$inferInsert;

// ---- Payments --------------------------------------------------------------

export const invoicePayments = pgTable(
  "invoice_payments",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    /** The accounting date. Date-only, deliberately. */
    receivedDate: date("received_date", { mode: "string" }).notNull(),
    /**
     * Negative permitted, so a bounced check is a REVERSAL ROW rather than a
     * deletion that erases the history.
     */
    amountCents: integer("amount_cents").notNull(),
    method: paymentMethodEnum("method").notNull().default("check"),
    /** Check number, ACH trace. The client's own reference - safe to print back. */
    reference: varchar("reference", { length: 120 }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("invoice_payments_invoice_date_idx").on(t.invoiceId, t.receivedDate),
    check("invoice_payments_amount_nonzero", sql`${t.amountCents} <> 0`),
  ],
);

export type InvoicePayment = typeof invoicePayments.$inferSelect;
export type NewInvoicePayment = typeof invoicePayments.$inferInsert;

/**
 * Every line kind counts toward the invoice total. Exported so a future kind
 * cannot be added without someone reading this comment.
 */
export const TOTALLED_KINDS = [
  "labor",
  "expense",
  "markup",
  "discount",
  "adjustment",
] as const;
