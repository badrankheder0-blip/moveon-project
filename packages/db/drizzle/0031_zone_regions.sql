ALTER TABLE "service_zones" ADD COLUMN "kind" text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_zones" ADD COLUMN "region_code" text;--> statement-breakpoint
ALTER TABLE "service_zones" ADD COLUMN "boundary" jsonb;--> statement-breakpoint
ALTER TABLE "service_zones" ADD CONSTRAINT "service_zones_kind_valid" CHECK ("service_zones"."kind" in ('custom', 'state', 'country'));