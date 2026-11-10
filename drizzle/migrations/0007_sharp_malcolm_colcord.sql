-- Consulting practice + invoicing.
--
-- Adds eight tables (clients, engagements, invoices, time_entries, expenses,
-- expense_receipts, invoice_line_items, invoice_payments), four enums and one
-- sequence. Purely additive: the only touch to an existing table is a nullable
-- clients.lead_id FK pointing AT leads, so nothing on the live marketing site
-- or the lead pipeline changes shape.
--
-- Three things to eyeball if this ever needs re-reviewing:
--   1. invoice_number_seq starts at 1001 and is the ONLY source of invoice
--      numbers. nextval serializes on a sequence row lock, so concurrent issues
--      cannot collide; gaps on rollback are expected and correct.
--   2. The two UNIQUE partial indexes on invoice_line_items.source_* are what
--      make double-billing the same hour or receipt a DATABASE error rather
--      than a code path someone can forget to call.
--   3. Money is integer cents (_cents), hours integer hundredths (_hundredths),
--      markup integer basis points (_bps). Calendar fields are `date`, not
--      timestamp. Nothing in the money or date path is a float or an instant.
CREATE TYPE "public"."engagement_status" AS ENUM('active', 'on_hold', 'completed', 'archived');--> statement-breakpoint
CREATE TYPE "public"."invoice_line_kind" AS ENUM('labor', 'expense', 'markup', 'discount', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'issued', 'partially_paid', 'paid', 'void');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('check', 'ach', 'wire', 'zelle', 'cash', 'card', 'other');--> statement-breakpoint
CREATE SEQUENCE "public"."invoice_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" varchar(160) NOT NULL,
	"contact_name" varchar(120) NOT NULL,
	"company_name" varchar(160),
	"email" varchar(255),
	"phone" varchar(32),
	"consent_at" timestamp with time zone,
	"consent_phone" varchar(32),
	"street_line1" varchar(160),
	"street_line2" varchar(160),
	"city" varchar(120),
	"state" varchar(64),
	"postal_code" varchar(20),
	"country" varchar(80) DEFAULT 'United States' NOT NULL,
	"notes" text,
	"archived" boolean DEFAULT false NOT NULL,
	"lead_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "engagements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"title" varchar(160) NOT NULL,
	"code" varchar(24),
	"description" text,
	"hourly_rate_cents" integer DEFAULT 20000 NOT NULL,
	"expense_markup_bps" integer DEFAULT 0 NOT NULL,
	"default_terms_net_days" integer DEFAULT 30 NOT NULL,
	"status" "engagement_status" DEFAULT 'active' NOT NULL,
	"start_date" date,
	"end_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engagements_rate_nonneg" CHECK ("engagements"."hourly_rate_cents" >= 0 and "engagements"."expense_markup_bps" >= 0 and "engagements"."expense_markup_bps" <= 10000 and "engagements"."default_terms_net_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "expense_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expense_id" uuid NOT NULL,
	"filename" varchar(255) NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"byte_size" integer NOT NULL,
	"data_base64" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"expense_date" date NOT NULL,
	"description" text NOT NULL,
	"vendor" varchar(120),
	"amount_cents" integer NOT NULL,
	"markup_applies" boolean DEFAULT true NOT NULL,
	"billable" boolean DEFAULT true NOT NULL,
	"invoice_id" uuid,
	"invoiced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_amount_nonzero" CHECK ("expenses"."amount_cents" <> 0)
);
--> statement-breakpoint
CREATE TABLE "invoice_line_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"kind" "invoice_line_kind" NOT NULL,
	"group_key" varchar(64) NOT NULL,
	"group_label" varchar(160) NOT NULL,
	"line_date" date,
	"description" text DEFAULT '' NOT NULL,
	"quantity_hundredths" integer NOT NULL,
	"unit_label" varchar(16) DEFAULT 'ea' NOT NULL,
	"unit_rate_cents" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"engagement_id" uuid,
	"source_time_entry_id" uuid,
	"source_expense_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoice_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"received_date" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"method" "payment_method" DEFAULT 'check' NOT NULL,
	"reference" varchar(120),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_payments_amount_nonzero" CHECK ("invoice_payments"."amount_cents" <> 0)
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"number" varchar(24),
	"number_seq" integer,
	"status" "invoice_status" DEFAULT 'draft' NOT NULL,
	"title" varchar(200) NOT NULL,
	"issue_date" date,
	"terms_net_days" integer DEFAULT 30 NOT NULL,
	"due_date" date,
	"currency" char(3) DEFAULT 'USD' NOT NULL,
	"notes" text,
	"internal_notes" text,
	"payment_instructions" text DEFAULT '' NOT NULL,
	"pay_to_name" varchar(160),
	"pay_url" varchar(500),
	"public_token" varchar(64),
	"public_token_issued_at" timestamp with time zone,
	"public_view_count" integer DEFAULT 0 NOT NULL,
	"public_last_viewed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"sent_to_email" varchar(255),
	"paid_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" varchar(300),
	"labor_subtotal_cents" integer DEFAULT 0 NOT NULL,
	"expense_subtotal_cents" integer DEFAULT 0 NOT NULL,
	"markup_base_cents" integer DEFAULT 0 NOT NULL,
	"markup_bps" integer DEFAULT 0 NOT NULL,
	"markup_cents" integer DEFAULT 0 NOT NULL,
	"discount_cents" integer DEFAULT 0 NOT NULL,
	"adjustment_cents" integer DEFAULT 0 NOT NULL,
	"subtotal_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer DEFAULT 0 NOT NULL,
	"amount_paid_cents" integer DEFAULT 0 NOT NULL,
	"labor_hours_hundredths" integer DEFAULT 0 NOT NULL,
	"bill_to_contact_name" varchar(120),
	"bill_to_company" varchar(160),
	"bill_to_street_line1" varchar(160),
	"bill_to_street_line2" varchar(160),
	"bill_to_city" varchar(120),
	"bill_to_state" varchar(64),
	"bill_to_postal_code" varchar(20),
	"bill_to_country" varchar(80),
	"bill_to_email" varchar(255),
	"from_name" varchar(160) DEFAULT 'Acme Construction' NOT NULL,
	"from_street" varchar(160),
	"from_city_line" varchar(160),
	"from_email" varchar(255),
	"from_phone" varchar(32),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_number_unique" UNIQUE("number"),
	CONSTRAINT "invoices_number_seq_unique" UNIQUE("number_seq"),
	CONSTRAINT "invoices_public_token_unique" UNIQUE("public_token"),
	CONSTRAINT "invoices_terms_and_markup_range" CHECK ("invoices"."terms_net_days" >= 0 and "invoices"."markup_bps" >= 0 and "invoices"."markup_bps" <= 10000)
);
--> statement-breakpoint
CREATE TABLE "time_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"hours_hundredths" integer NOT NULL,
	"description" text NOT NULL,
	"rate_cents_override" integer,
	"billable" boolean DEFAULT true NOT NULL,
	"invoice_id" uuid,
	"invoiced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_entries_quarter_hours" CHECK ("time_entries"."hours_hundredths" > 0 and "time_entries"."hours_hundredths" % 25 = 0)
);
--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_source_time_entry_id_time_entries_id_fk" FOREIGN KEY ("source_time_entry_id") REFERENCES "public"."time_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_source_expense_id_expenses_id_fk" FOREIGN KEY ("source_expense_id") REFERENCES "public"."expenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clients_archived_name_idx" ON "clients" USING btree ("archived","display_name");--> statement-breakpoint
CREATE INDEX "clients_lead_idx" ON "clients" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "clients_consent_at_idx" ON "clients" USING btree ("consent_at") WHERE "clients"."consent_at" is not null;--> statement-breakpoint
CREATE INDEX "engagements_client_status_idx" ON "engagements" USING btree ("client_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "engagements_code_key" ON "engagements" USING btree ("code") WHERE "engagements"."code" is not null;--> statement-breakpoint
CREATE INDEX "expense_receipts_expense_idx" ON "expense_receipts" USING btree ("expense_id");--> statement-breakpoint
CREATE INDEX "expenses_engagement_date_idx" ON "expenses" USING btree ("engagement_id","expense_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "expenses_unbilled_idx" ON "expenses" USING btree ("engagement_id","expense_date") WHERE "expenses"."invoice_id" is null and "expenses"."billable";--> statement-breakpoint
CREATE INDEX "expenses_invoice_idx" ON "expenses" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_line_items_invoice_sort_idx" ON "invoice_line_items" USING btree ("invoice_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_line_items_source_time_entry_key" ON "invoice_line_items" USING btree ("source_time_entry_id") WHERE "invoice_line_items"."source_time_entry_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_line_items_source_expense_key" ON "invoice_line_items" USING btree ("source_expense_id") WHERE "invoice_line_items"."source_expense_id" is not null;--> statement-breakpoint
CREATE INDEX "invoice_payments_invoice_date_idx" ON "invoice_payments" USING btree ("invoice_id","received_date");--> statement-breakpoint
CREATE INDEX "invoices_status_issue_idx" ON "invoices" USING btree ("status","issue_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "invoices_client_issue_idx" ON "invoices" USING btree ("client_id","issue_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "invoices_due_idx" ON "invoices" USING btree ("due_date") WHERE "invoices"."status" in ('issued', 'partially_paid');--> statement-breakpoint
CREATE INDEX "time_entries_engagement_date_idx" ON "time_entries" USING btree ("engagement_id","work_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "time_entries_unbilled_idx" ON "time_entries" USING btree ("engagement_id","work_date") WHERE "time_entries"."invoice_id" is null and "time_entries"."billable";--> statement-breakpoint
CREATE INDEX "time_entries_invoice_idx" ON "time_entries" USING btree ("invoice_id");