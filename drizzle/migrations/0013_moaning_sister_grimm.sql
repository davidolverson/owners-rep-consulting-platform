CREATE TYPE "public"."jurisdiction_delivery_mode" AS ENUM('remote', 'on_site', 'mixed');--> statement-breakpoint
CREATE TYPE "public"."jurisdiction_disposition" AS ENUM('pending', 'proceed', 'proceed_with_bounded_scope', 'local_review_required', 'refer', 'decline');--> statement-breakpoint
CREATE TABLE "commercial_authority" (
	"user_id" text PRIMARY KEY NOT NULL,
	"user_email" varchar(255) NOT NULL,
	"granted_by" varchar(255) NOT NULL,
	"note" text,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_setting_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"setting_key" varchar(64) NOT NULL,
	"old_value_cents" integer,
	"new_value_cents" integer NOT NULL,
	"actor_user_id" varchar(64) NOT NULL,
	"actor_email" varchar(255) NOT NULL,
	"effective_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jurisdiction_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"client_country" varchar(80) NOT NULL,
	"client_region" varchar(120),
	"project_country" varchar(80) NOT NULL,
	"project_region" varchar(120),
	"delivery_mode" "jurisdiction_delivery_mode" NOT NULL,
	"offer" varchar(160) NOT NULL,
	"activities" text NOT NULL,
	"regulated_activities" text,
	"licensing_determination" text,
	"travel_authorisation_determination" text,
	"privacy_consideration" text NOT NULL,
	"sanctions_consideration" text NOT NULL,
	"tax_consideration" text,
	"disposition" "jurisdiction_disposition" DEFAULT 'pending' NOT NULL,
	"bounded_scope_limitation" text,
	"reviewed_by" varchar(320) NOT NULL,
	"reviewed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jurisdiction_reviews_bounded_scope_needs_limitation" CHECK ("jurisdiction_reviews"."disposition" <> 'proceed_with_bounded_scope' or ("jurisdiction_reviews"."bounded_scope_limitation" is not null and length(btrim("jurisdiction_reviews"."bounded_scope_limitation")) > 0))
);
--> statement-breakpoint
ALTER TABLE "jurisdiction_reviews" ADD CONSTRAINT "jurisdiction_reviews_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_setting_changes_key_time_idx" ON "site_setting_changes" USING btree ("setting_key","effective_at");--> statement-breakpoint
CREATE UNIQUE INDEX "jurisdiction_reviews_engagement_key" ON "jurisdiction_reviews" USING btree ("engagement_id");--> statement-breakpoint
CREATE INDEX "jurisdiction_reviews_disposition_idx" ON "jurisdiction_reviews" USING btree ("disposition");