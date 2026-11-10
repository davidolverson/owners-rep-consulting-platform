-- Drop any rows whose service_type wouldn't survive the new enum cast.
-- Phase 1 transition: site_prep/grading/hauling/etc -> kitchen_remodel/bath/etc.
-- Smoke-test data only; no real leads yet.
DELETE FROM "leads" WHERE "service_type"::text NOT IN ('kitchen_remodel', 'bath_remodel', 'full_renovation', 'addition', 'exterior', 'investor_flip', 'other');--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "service_type" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."service_type";--> statement-breakpoint
CREATE TYPE "public"."service_type" AS ENUM('kitchen_remodel', 'bath_remodel', 'full_renovation', 'addition', 'exterior', 'investor_flip', 'other');--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "service_type" SET DATA TYPE "public"."service_type" USING "service_type"::"public"."service_type";