-- TCPA consent record for lead phone numbers.
--
-- The quote form has always required a phone number and has never recorded
-- whether the visitor agreed to be called or texted at it. The consent record
-- IS the evidence, and it is the one part that cannot be added retroactively:
-- every row that existed before this migration has no consent and must be
-- treated as call-only.
--
-- Consent attaches to the NUMBER, not the person, so the number consented to is
-- stored beside the timestamp. A row whose phone is later corrected no longer
-- matches, and must read as unconsented rather than inherit permission for a
-- number nobody agreed to.
ALTER TABLE "leads" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consent_phone" varchar(32);--> statement-breakpoint
CREATE INDEX "leads_consent_at_idx" ON "leads" USING btree ("consent_at") WHERE "leads"."consent_at" is not null;
