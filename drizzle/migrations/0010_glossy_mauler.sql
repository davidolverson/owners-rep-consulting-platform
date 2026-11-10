CREATE TABLE "site_settings" (
	"id" varchar(20) PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	"hourly_rate_cents" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "engagements" ALTER COLUMN "hourly_rate_cents" SET DEFAULT 35000;--> statement-breakpoint
ALTER TABLE "invoices" ALTER COLUMN "from_name" SET DEFAULT 'Acme Advisory';