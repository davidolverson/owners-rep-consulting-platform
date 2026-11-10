CREATE TABLE "consent_events" (
	"id" varchar(36) PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_type" varchar(16) NOT NULL,
	"subject_id" varchar(36) NOT NULL,
	"action" varchar(24) NOT NULL,
	"phone" varchar(32),
	"consent_at" timestamp with time zone,
	"disclosure_version" varchar(64),
	"actor" varchar(320) NOT NULL,
	"note" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "consent_events_subject_idx" ON "consent_events" USING btree ("subject_type","subject_id","recorded_at");--> statement-breakpoint
CREATE INDEX "consent_events_phone_idx" ON "consent_events" USING btree ("phone");--> statement-breakpoint
-- ⛔ HAND-APPENDED. DRIZZLE CANNOT WRITE A TRIGGER OR A CHECK IT DID NOT
-- DECLARE. Regenerating this migration DELETES everything below this line, and
-- typecheck, lint, the full suite and the build all stay green while it does,
-- because nothing in the suite reads a trigger. That is exactly how the
-- agreement immutability rules in 0012 were nearly lost.
-- tests/migration-integrity.test.ts reads the SHIPPED BYTES of this file for
-- each guard below. If you regenerate, restore these by hand and re-run it.

-- The vocabulary. Varchar + CHECK rather than a pg enum on purpose: a newly
-- added enum value cannot be USED in the transaction that adds it (see 0014),
-- so an enum would make every future addition a two-migration dance.
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_subject_type_known"
  CHECK ("subject_type" IN ('client','lead','booking'));--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_action_known"
  CHECK ("action" IN ('given','withdrawn','carried_forward'));--> statement-breakpoint

-- A `given` or `carried_forward` row without the triple is not evidence of
-- anything. A `withdrawn` row must NOT carry a consent timestamp, or a
-- revocation reads as a consent.
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_given_is_complete"
  CHECK (
    "action" = 'withdrawn'
    OR ("consent_at" IS NOT NULL AND "phone" IS NOT NULL AND "disclosure_version" IS NOT NULL)
  );--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_withdrawn_has_no_consent"
  CHECK ("action" <> 'withdrawn' OR "consent_at" IS NULL);--> statement-breakpoint

-- APPEND-ONLY. The whole point of the table. Enforced here rather than in the
-- application because the application is precisely what destroyed the evidence
-- the first time.
CREATE OR REPLACE FUNCTION consent_events_no_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'consent_events is append-only: a consent record is evidence and cannot be % once written', lower(TG_OP);
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

CREATE TRIGGER consent_events_no_update
  BEFORE UPDATE ON "consent_events"
  FOR EACH ROW EXECUTE FUNCTION consent_events_no_mutation();--> statement-breakpoint

CREATE TRIGGER consent_events_no_delete
  BEFORE DELETE ON "consent_events"
  FOR EACH ROW EXECUTE FUNCTION consent_events_no_mutation();
