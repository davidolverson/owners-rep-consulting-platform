-- Consulting intake on the existing leads table (2026-08-04).
--
-- PURELY ADDITIVE AND ENTIRELY NULLABLE. Four new enum types, four new nullable
-- columns on `leads`, one partial index. No existing column is altered, no
-- existing row is rewritten, and no NOT NULL is added, so the live quote form
-- keeps working unchanged through the deploy window in both directions.
--
-- `lead_kind` NULL means the row predates this migration and is a remodel lead.
-- Read it through isConsultingLead() in lib/leads-display.ts, never as
-- `lead_kind <> 'consulting'` - that is NULL-false in SQL and would hide the
-- entire back catalogue.
--
-- `service_type` is deliberately NOT extended: lib/services.ts and that enum are
-- kept in sync by tests/services.test.ts, and consulting is a different way to
-- buy the same expertise, not a sixth remodel scope.
CREATE TYPE "public"."client_role" AS ENUM('homeowner', 'investor', 'builder', 'agent', 'other');--> statement-breakpoint
CREATE TYPE "public"."consulting_engagement" AS ENUM('consultation', 'coaching', 'project_management', 'not_sure');--> statement-breakpoint
CREATE TYPE "public"."lead_kind" AS ENUM('remodel', 'consulting');--> statement-breakpoint
CREATE TYPE "public"."project_value_band" AS ENUM('under_25k', '25k_100k', '100k_500k', '500k_plus', 'not_sure');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "lead_kind" "lead_kind";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consulting_engagement" "consulting_engagement";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "client_role" "client_role";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "project_value_band" "project_value_band";--> statement-breakpoint
CREATE INDEX "leads_lead_kind_created_idx" ON "leads" USING btree ("lead_kind","created_at" DESC NULLS LAST) WHERE "leads"."lead_kind" is not null;