CREATE TABLE "sales_quote_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_quotes" ADD COLUMN "customer_type" text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_quote_files" ADD CONSTRAINT "sales_quote_files_quote_id_sales_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."sales_quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_quote_files" ADD CONSTRAINT "sales_quote_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_quote_files_quote_idx" ON "sales_quote_files" USING btree ("quote_id");--> statement-breakpoint
UPDATE "sales_quotes" SET "customer_type" = 'business' WHERE coalesce(trim("company"), '') <> '';
