CREATE TABLE "agreements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"engagement_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"template_version" varchar(40) NOT NULL,
	"executed_body_snapshot" text,
	"executed_body_sha256" varchar(64),
	"effective_date" date NOT NULL,
	"executed_at" timestamp with time zone,
	"signatory_name" varchar(160),
	"signatory_email" varchar(255),
	"signature_method" text,
	"signature_ip" varchar(64),
	"signature_user_agent" text,
	"hourly_rate_cents_snapshot" integer,
	"expense_markup_bps_snapshot" integer,
	"terms_net_days_snapshot" integer,
	"retrieval_token" varchar(64),
	"superseded_by_agreement_id" uuid,
	"superseded_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agreements_executed_is_complete" CHECK ("agreements"."executed_at" is null or (
        "agreements"."executed_body_snapshot" is not null
        and "agreements"."executed_body_sha256" is not null
        and "agreements"."signatory_name" is not null
        and "agreements"."signature_method" is not null
        and "agreements"."hourly_rate_cents_snapshot" is not null
        and "agreements"."expense_markup_bps_snapshot" is not null
        and "agreements"."terms_net_days_snapshot" is not null
      )),
	CONSTRAINT "agreements_draft_has_no_signature" CHECK ("agreements"."executed_at" is not null or (
        "agreements"."executed_body_snapshot" is null
        and "agreements"."executed_body_sha256" is null
        and "agreements"."signatory_name" is null
        and "agreements"."signature_method" is null
      )),
	CONSTRAINT "agreements_snapshot_amounts_sane" CHECK (("agreements"."hourly_rate_cents_snapshot" is null or "agreements"."hourly_rate_cents_snapshot" >= 0)
        and ("agreements"."expense_markup_bps_snapshot" is null or ("agreements"."expense_markup_bps_snapshot" >= 0 and "agreements"."expense_markup_bps_snapshot" <= 10000))
        and ("agreements"."terms_net_days_snapshot" is null or "agreements"."terms_net_days_snapshot" >= 0)),
	CONSTRAINT "agreements_supersession_is_coherent" CHECK (("agreements"."superseded_by_agreement_id" is null) = ("agreements"."superseded_at" is null)
        and ("agreements"."superseded_by_agreement_id" is null or "agreements"."superseded_by_agreement_id" <> "agreements"."id")),
	CONSTRAINT "agreements_void_has_reason" CHECK (("agreements"."voided_at" is null) = ("agreements"."void_reason" is null)),
	CONSTRAINT "agreements_sha256_is_hex" CHECK ("agreements"."executed_body_sha256" is null or "agreements"."executed_body_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agreements_engagement_idx" ON "agreements" USING btree ("engagement_id");--> statement-breakpoint
CREATE INDEX "agreements_client_idx" ON "agreements" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agreements_retrieval_token_key" ON "agreements" USING btree ("retrieval_token") WHERE "agreements"."retrieval_token" is not null;--> statement-breakpoint
-- ---------------------------------------------------------------------------
-- AN EXECUTED AGREEMENT DOES NOT CHANGE.
--
-- The CHECK constraints above enforce SHAPE - that an executed row carries its
-- text, its signatory, and its price. They cannot enforce IMMUTABILITY, because
-- a CHECK sees only the new row and never the old one. So the rule that
-- actually matters needs a trigger.
--
-- Why it matters: the state e-signature statute (UETA) makes an electronically signed agreement
-- enforceable, but enforceability presumes you can show WHAT was signed. A row
-- whose executed text can be edited afterwards proves nothing, and the edit
-- would leave no trace. This is the same defect as an editable TCPA disclosure,
-- and it gets the same answer.
--
-- Corrections happen by SUPERSESSION - a new agreement row that the old one
-- points at - or by VOIDING with a stated reason. Both are recorded. Neither
-- rewrites history. What was agreed in March stays what was agreed in March.
--
-- Deliberately NOT frozen after execution: superseded_by_agreement_id,
-- superseded_at, voided_at, void_reason, updated_at. Those are how the lifecycle
-- is recorded, and freezing them would make an executed agreement impossible to
-- supersede or void at all.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION agreements_reject_mutation_after_execution()
RETURNS trigger AS $$
BEGIN
  IF OLD.executed_at IS NOT NULL THEN
    IF NEW.executed_body_snapshot IS DISTINCT FROM OLD.executed_body_snapshot
       OR NEW.executed_body_sha256 IS DISTINCT FROM OLD.executed_body_sha256
       OR NEW.executed_at IS DISTINCT FROM OLD.executed_at
       OR NEW.template_version IS DISTINCT FROM OLD.template_version
       OR NEW.effective_date IS DISTINCT FROM OLD.effective_date
       OR NEW.signatory_name IS DISTINCT FROM OLD.signatory_name
       OR NEW.signatory_email IS DISTINCT FROM OLD.signatory_email
       OR NEW.signature_method IS DISTINCT FROM OLD.signature_method
       OR NEW.signature_ip IS DISTINCT FROM OLD.signature_ip
       OR NEW.signature_user_agent IS DISTINCT FROM OLD.signature_user_agent
       OR NEW.hourly_rate_cents_snapshot IS DISTINCT FROM OLD.hourly_rate_cents_snapshot
       OR NEW.expense_markup_bps_snapshot IS DISTINCT FROM OLD.expense_markup_bps_snapshot
       OR NEW.terms_net_days_snapshot IS DISTINCT FROM OLD.terms_net_days_snapshot
       OR NEW.engagement_id IS DISTINCT FROM OLD.engagement_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
    THEN
      RAISE EXCEPTION
        'agreements: executed agreement % is immutable; supersede or void it instead', OLD.id
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER agreements_no_mutation_after_execution
  BEFORE UPDATE ON "agreements"
  FOR EACH ROW EXECUTE FUNCTION agreements_reject_mutation_after_execution();--> statement-breakpoint
-- Deleting an executed agreement is the same act as editing it, with fewer
-- traces. Void it; the row and its reason stay.
CREATE OR REPLACE FUNCTION agreements_reject_delete_after_execution()
RETURNS trigger AS $$
BEGIN
  IF OLD.executed_at IS NOT NULL THEN
    RAISE EXCEPTION
      'agreements: executed agreement % cannot be deleted; void it instead', OLD.id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER agreements_no_delete_after_execution
  BEFORE DELETE ON "agreements"
  FOR EACH ROW EXECUTE FUNCTION agreements_reject_delete_after_execution();--> statement-breakpoint
-- Self-reference for supersession. Added after the table exists rather than
-- inline, since the column points back into this same table.
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_superseded_by_fk"
  FOREIGN KEY ("superseded_by_agreement_id") REFERENCES "agreements"("id") ON DELETE RESTRICT;
