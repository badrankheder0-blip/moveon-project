ALTER TABLE "service_zones" DROP CONSTRAINT "service_zones_kind_valid";--> statement-breakpoint
ALTER TABLE "service_zones" ADD COLUMN "places" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "service_zones" ADD CONSTRAINT "service_zones_kind_valid" CHECK ("service_zones"."kind" in ('custom', 'cities', 'state', 'country'));