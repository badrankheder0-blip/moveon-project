CREATE TABLE "order_team_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"team_id" uuid,
	"team_name" text NOT NULL,
	"area_name" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"decided_by" uuid,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_team_offers_status_check" CHECK ("order_team_offers"."status" in ('pending', 'accepted', 'rejected', 'withdrawn'))
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "actor_name" text;--> statement-breakpoint
ALTER TABLE "order_team_offers" ADD CONSTRAINT "order_team_offers_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_team_offers" ADD CONSTRAINT "order_team_offers_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_team_offers" ADD CONSTRAINT "order_team_offers_decided_by_employees_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_team_offers_order_idx" ON "order_team_offers" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "order_team_offers_current_idx" ON "order_team_offers" USING btree ("order_id") WHERE "order_team_offers"."is_current";
--> statement-breakpoint
UPDATE "service_zones" AS zone
SET "team_id" = team."id"
FROM "teams" AS team
WHERE zone."team_id" IS NULL AND team."is_active"
AND (
  (zone."name" = 'Köln & Bonn' AND team."name" = 'Team A' AND team."area" = 'Köln')
  OR (zone."name" = 'Düsseldorf & Niederrhein' AND team."name" = 'Team B' AND team."area" = 'Düsseldorf')
  OR (zone."name" = 'Ruhrgebiet' AND team."name" = 'Team C' AND team."area" = 'Ruhrgebiet')
);
--> statement-breakpoint
CREATE FUNCTION "public"."notify_mon_audit_changed"() RETURNS trigger AS $$
BEGIN
  IF NOT NEW."actor_is_system" THEN
    PERFORM pg_notify('mon_audit_changed', '');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "audit_logs_notify" AFTER INSERT ON "public"."audit_logs"
FOR EACH ROW EXECUTE FUNCTION "public"."notify_mon_audit_changed"();
