CREATE TABLE "crew_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"label" text,
	"colour" text DEFAULT '#5f6b64' NOT NULL,
	"built_in" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "crew_options_kind" CHECK ("crew_options"."kind" in ('role', 'status'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "crew_options_kind_key_idx" ON "crew_options" USING btree ("kind","key");--> statement-breakpoint
INSERT INTO "crew_options" ("kind", "key", "colour", "built_in", "sort_order") VALUES
	('role', 'team_lead', '#b7122b', true, 0),
	('role', 'driver', '#2d5a8c', true, 1),
	('role', 'mover', '#4a514d', true, 2),
	('role', 'cleaner', '#3f705a', true, 3),
	('status', 'available', '#3f705a', true, 0),
	('status', 'holiday', '#5c4a00', true, 1),
	('status', 'sick', '#b7122b', true, 2)
ON CONFLICT DO NOTHING;
