CREATE TYPE "public"."network_request_type" AS ENUM('information', 'introduction', 'consulting');--> statement-breakpoint
ALTER TYPE "public"."lead_kind" ADD VALUE 'network';--> statement-breakpoint
CREATE TABLE "network_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(64) NOT NULL,
	"title" varchar(120) NOT NULL,
	"eyebrow" varchar(120) NOT NULL,
	"relationship_label" varchar(160) NOT NULL,
	"summary" varchar(500) NOT NULL,
	"location_label" varchar(160),
	"external_url" varchar(500) NOT NULL,
	"primary_cta_label" varchar(80) NOT NULL,
	"secondary_cta_enabled" boolean DEFAULT false NOT NULL,
	"price_label" varchar(160),
	"price_qualification" text,
	"price_confirmed_at" timestamp with time zone,
	"price_confirmed_by" varchar(255),
	"price_source_note" text,
	"price_valid_through" timestamp with time zone,
	"image_key" varchar(160),
	"image_alt" varchar(240),
	"media_rights_note" text,
	"disclosure" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "network_entries_price_qualified" CHECK ("network_entries"."price_label" is null or "network_entries"."price_qualification" is not null),
	CONSTRAINT "network_entries_price_confirmation_paired" CHECK (("network_entries"."price_confirmed_at" is null) = ("network_entries"."price_confirmed_by" is null)),
	CONSTRAINT "network_entries_image_alt_present" CHECK ("network_entries"."image_key" is null or "network_entries"."image_alt" is not null)
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "network_interest_key" varchar(64);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "network_request_type" "network_request_type";--> statement-breakpoint
CREATE UNIQUE INDEX "network_entries_key_idx" ON "network_entries" USING btree ("key");--> statement-breakpoint
CREATE INDEX "network_entries_published_order_idx" ON "network_entries" USING btree ("published","display_order") WHERE "network_entries"."published";--> statement-breakpoint
CREATE UNIQUE INDEX "network_entries_one_featured_idx" ON "network_entries" USING btree ((true)) WHERE "network_entries"."published" and "network_entries"."featured";--> statement-breakpoint
CREATE INDEX "leads_network_interest_created_idx" ON "leads" USING btree ("network_interest_key","created_at" DESC NULLS LAST) WHERE "leads"."network_interest_key" is not null;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_network_key_matches_kind" CHECK (case when "leads"."lead_kind"::text = 'network' then "leads"."network_interest_key" is not null else "leads"."network_interest_key" is null end);--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_network_request_type_matches_kind" CHECK (case when "leads"."lead_kind"::text = 'network' then "leads"."network_request_type" is not null else "leads"."network_request_type" is null end);