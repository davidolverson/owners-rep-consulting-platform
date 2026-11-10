CREATE TYPE "public"."consulting_lead_status" AS ENUM('new', 'information_required', 'accepted', 'waitlisted', 'declined', 'referred', 'closed');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consulting_status" "consulting_lead_status";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consulting_status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consulting_status_by" varchar(255);