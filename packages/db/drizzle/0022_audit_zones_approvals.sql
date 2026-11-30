CREATE TABLE "approval_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" uuid,
	"requester_email" text NOT NULL,
	"requester_name" text,
	"payload" jsonb NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"result" jsonb,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "entity_label" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "approval_pages" jsonb DEFAULT '["invoices","reports"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "service_zones" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approval_requests_status_idx" ON "approval_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "approval_requests_requester_idx" ON "approval_requests" USING btree ("requested_by","created_at");--> statement-breakpoint
ALTER TABLE "service_zones" ADD CONSTRAINT "service_zones_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The audit trail is append-only, enforced by the database itself: no
-- UPDATE, DELETE or TRUNCATE gets through, whoever sends it. The one change
-- allowed is the foreign key's own ON DELETE SET NULL when the acting account
-- is deleted — the entry keeps the email it captured and stays readable.
CREATE OR REPLACE FUNCTION "audit_logs_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL
       AND (NEW.id, NEW.actor_email, NEW.actor_is_system, NEW.action, NEW.entity_type, NEW.entity_id,
            NEW.entity_label, NEW.changes, NEW.ip_address, NEW.request_id, NEW.created_at)
           IS NOT DISTINCT FROM
           (OLD.id, OLD.actor_email, OLD.actor_is_system, OLD.action, OLD.entity_type, OLD.entity_id,
            OLD.entity_label, OLD.changes, OLD.ip_address, OLD.request_id, OLD.created_at)
    THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only: % is not allowed', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_update_delete" BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only"();--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION "audit_logs_append_only"();