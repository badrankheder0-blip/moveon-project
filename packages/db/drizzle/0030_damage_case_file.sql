CREATE TABLE "damage_claim_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"uploaded_by" uuid,
	"uploader_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "damage_claims" ADD COLUMN "case_number" text;--> statement-breakpoint
ALTER TABLE "damage_claims" ADD COLUMN "case_file" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "damage_claim_files" ADD CONSTRAINT "damage_claim_files_claim_id_damage_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."damage_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "damage_claim_files" ADD CONSTRAINT "damage_claim_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "damage_claim_files_claim_idx" ON "damage_claim_files" USING btree ("claim_id");--> statement-breakpoint
CREATE UNIQUE INDEX "damage_claims_case_number_idx" ON "damage_claims" USING btree ("case_number");--> statement-breakpoint
WITH numbered AS (
	SELECT "id", EXTRACT(YEAR FROM "created_at" AT TIME ZONE 'Europe/Berlin')::int AS "y",
		ROW_NUMBER() OVER (PARTITION BY EXTRACT(YEAR FROM "created_at" AT TIME ZONE 'Europe/Berlin') ORDER BY "created_at", "id") AS "n"
	FROM "damage_claims"
)
UPDATE "damage_claims" SET "case_number" = 'SF-' || numbered."y" || '-' || LPAD(numbered."n"::text, 4, '0')
FROM numbered WHERE numbered."id" = "damage_claims"."id";--> statement-breakpoint
INSERT INTO "document_counters" ("kind", "year", "last")
SELECT 'claim', EXTRACT(YEAR FROM "created_at" AT TIME ZONE 'Europe/Berlin')::int, COUNT(*) FROM "damage_claims" GROUP BY 2
ON CONFLICT ("kind", "year") DO UPDATE SET "last" = GREATEST("document_counters"."last", EXCLUDED."last");
