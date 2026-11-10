CREATE TABLE "testimonials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author" varchar(120) NOT NULL,
	"role" varchar(120),
	"location" varchar(120),
	"rating" integer,
	"quote" text NOT NULL,
	"project_slug" varchar(120),
	"published" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "testimonials_published_sort_idx" ON "testimonials" USING btree ("published","sort_order");