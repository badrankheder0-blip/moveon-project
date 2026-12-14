ALTER TABLE "sales_quotes" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales_quotes" ADD COLUMN "withdraw_reason" text;