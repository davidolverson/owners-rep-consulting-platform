CREATE TYPE "public"."revocation_source" AS ENUM('sms_keyword', 'sms_freeform', 'email', 'phone_call', 'web_form', 'operator_entry', 'other');--> statement-breakpoint
CREATE TABLE "phone_suppressions" (
	"id" varchar(36) PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"phone_normalised" varchar(32) NOT NULL,
	"phone_as_given" varchar(64) NOT NULL,
	"revoked_at" timestamp with time zone NOT NULL,
	"revocation_source" "revocation_source" NOT NULL,
	"revocation_method" text NOT NULL,
	"evidence" text,
	"superseded_by_consent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "consent_disclosure_version" varchar(40);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consent_disclosure_version" varchar(40);--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "consent_disclosure_version" varchar(40);--> statement-breakpoint
CREATE UNIQUE INDEX "phone_suppressions_active_number_idx" ON "phone_suppressions" USING btree ("phone_normalised") WHERE "phone_suppressions"."superseded_by_consent_at" is null;--> statement-breakpoint
CREATE INDEX "phone_suppressions_revoked_at_idx" ON "phone_suppressions" USING btree ("revoked_at");--> statement-breakpoint
-- ---------------------------------------------------------------------------
-- CONSENT WITHOUT A DISCLOSURE VERSION IS NOT CONSENT ANYONE CAN PROVE.
--
-- 47 CFR 64.1200(f)(9)(i) makes consent an agreement to a SPECIFIC disclosure,
-- so a row saying "they consented" without saying to what is an assertion, not
-- evidence. Application code sets both together today; a CHECK constraint is
-- what makes that still true after the next refactor, a manual UPDATE, a
-- backfill script, or a seed fixture.
--
-- Written as VALIDATED constraints, not NOT VALID, and that choice is load
-- bearing. Production held ZERO consent rows when this was authored
-- (REVIEW-NOTE section 2), so validation is free and the
-- clean start is preserved. If consent rows HAVE been collected by the time
-- this is released, ADD CONSTRAINT will FAIL and the deploy will stop.
--
-- That is the intended behaviour. A NOT VALID constraint would let the
-- migration succeed while leaving unprovable consent rows in place, admitting
-- exactly the records this exists to prevent, and nobody would be told. A
-- failed migration is a conversation; a silent exemption is a defect that
-- surfaces during a dispute.
--
-- IF IT FAILS: do not weaken the constraint. Count the offending rows, decide
-- deliberately whether they can be attributed to a known disclosure version,
-- and backfill or null the consent - then migrate.
-- ---------------------------------------------------------------------------
ALTER TABLE "leads" ADD CONSTRAINT "leads_consent_needs_disclosure"
  CHECK ("consent_at" IS NULL OR "consent_disclosure_version" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_consent_needs_disclosure"
  CHECK ("consent_at" IS NULL OR "consent_disclosure_version" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_consent_needs_disclosure"
  CHECK ("consent_at" IS NULL OR "consent_disclosure_version" IS NOT NULL);--> statement-breakpoint
-- The same pairing rule the application already enforced for the number, now
-- also at the database level: consent_at and consent_phone are set together or
-- not at all. Neither half means anything alone.
ALTER TABLE "leads" ADD CONSTRAINT "leads_consent_needs_phone"
  CHECK (("consent_at" IS NULL) = ("consent_phone" IS NULL));--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_consent_needs_phone"
  CHECK (("consent_at" IS NULL) = ("consent_phone" IS NULL));--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_consent_needs_phone"
  CHECK (("consent_at" IS NULL) = ("consent_phone" IS NULL));--> statement-breakpoint
-- A suppression that has been superseded by re-consent must record re-consent
-- as having happened AFTER the revocation. A row claiming otherwise is a
-- corrupt audit trail, and the whole value of this table is that it is not one.
ALTER TABLE "phone_suppressions" ADD CONSTRAINT "phone_suppressions_reconsent_after_revocation"
  CHECK ("superseded_by_consent_at" IS NULL OR "superseded_by_consent_at" >= "revoked_at");
