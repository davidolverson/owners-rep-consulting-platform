CREATE TYPE "public"."booking_cancelled_by" AS ENUM('client', 'office');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('confirmed', 'completed', 'cancelled', 'no_show');--> statement-breakpoint
CREATE TABLE "availability_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exception_date" date NOT NULL,
	"opens" boolean DEFAULT false NOT NULL,
	"start_minute" integer,
	"end_minute" integer,
	"reason" varchar(160),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_exceptions_minutes" CHECK (("availability_exceptions"."start_minute" is null and "availability_exceptions"."end_minute" is null) or ("availability_exceptions"."start_minute" >= 0 and "availability_exceptions"."end_minute" <= 1440 and "availability_exceptions"."start_minute" < "availability_exceptions"."end_minute")),
	CONSTRAINT "availability_exceptions_open_needs_window" CHECK ("availability_exceptions"."opens" = false or ("availability_exceptions"."start_minute" is not null and "availability_exceptions"."end_minute" is not null))
);
--> statement-breakpoint
CREATE TABLE "availability_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"weekday" smallint NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"label" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_rules_weekday_range" CHECK ("availability_rules"."weekday" between 0 and 6),
	CONSTRAINT "availability_rules_minutes" CHECK ("availability_rules"."start_minute" >= 0 and "availability_rules"."end_minute" <= 1440 and "availability_rules"."start_minute" < "availability_rules"."end_minute")
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slot_date" date NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"duration_minutes" integer NOT NULL,
	"kind_slug" varchar(40) NOT NULL,
	"kind_label" varchar(80) NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" varchar(32) NOT NULL,
	"consent_at" timestamp with time zone,
	"consent_phone" varchar(32),
	"topic" text,
	"project_location" varchar(200),
	"meeting_preference" varchar(40),
	"source" varchar(120),
	"status" "booking_status" DEFAULT 'confirmed' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" "booking_cancelled_by",
	"cancel_reason" varchar(300),
	"admin_notes" text,
	"lead_id" uuid,
	"client_id" uuid,
	"manage_token" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_manage_token_unique" UNIQUE("manage_token"),
	CONSTRAINT "bookings_minutes_coherent" CHECK ("bookings"."start_minute" >= 0 and "bookings"."end_minute" <= 1440 and "bookings"."end_minute" = "bookings"."start_minute" + "bookings"."duration_minutes" and "bookings"."duration_minutes" > 0),
	CONSTRAINT "bookings_cancel_fields" CHECK (("bookings"."status" = 'cancelled') = ("bookings"."cancelled_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_exceptions_date_idx" ON "availability_exceptions" USING btree ("exception_date");--> statement-breakpoint
CREATE INDEX "availability_rules_weekday_idx" ON "availability_rules" USING btree ("weekday","start_minute");--> statement-breakpoint
CREATE INDEX "bookings_date_start_idx" ON "bookings" USING btree ("slot_date","start_minute");--> statement-breakpoint
CREATE INDEX "bookings_status_date_idx" ON "bookings" USING btree ("status","slot_date");--> statement-breakpoint
CREATE INDEX "bookings_email_idx" ON "bookings" USING btree ("email");--> statement-breakpoint
CREATE INDEX "bookings_client_idx" ON "bookings" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_live_slot_key" ON "bookings" USING btree ("slot_date","start_minute") WHERE "bookings"."status" <> 'cancelled';--> statement-breakpoint
--
-- HAND-WRITTEN ADDITION. Drizzle cannot express an EXCLUDE constraint, so this
-- block is appended to the generated file and must survive a regeneration.
--
-- The unique index above catches two bookings at the SAME start minute. It does
-- NOT catch a 2-hour booking at 2:00 PM overlapping a 1-hour booking at 3:00 PM,
-- because those are different start minutes. The slot generator hides the
-- overlap, but check-then-insert always has a window between the check and the
-- insert, and "two strangers at the same address at 3 PM" is the one booking bug
-- a human always notices.
--
-- An exclusion constraint closes it in the database, where the race cannot get
-- in. Cancelled rows are excluded from the constraint so a cancelled slot is
-- genuinely reusable.
--
-- btree_gist is what allows the plain-equality `slot_date WITH =` operand to sit
-- alongside a GiST range operand. It ships with the postgres-contrib package
-- that the official postgres image already includes.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
        "slot_date" WITH =,
        int4range("start_minute", "end_minute") WITH &&
) WHERE ("status" <> 'cancelled');