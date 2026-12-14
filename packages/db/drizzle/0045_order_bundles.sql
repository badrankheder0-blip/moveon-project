CREATE TABLE "order_bundles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"user_id" uuid NOT NULL,
	"filename" text,
	"data" "bytea",
	"sent_at" timestamp with time zone,
	"send_after" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "bundle_id" uuid;--> statement-breakpoint
ALTER TABLE "order_bundles" ADD CONSTRAINT "order_bundles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "order_bundles_reference_idx" ON "order_bundles" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "order_bundles_user_idx" ON "order_bundles" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "order_bundles_unsent_idx" ON "order_bundles" USING btree ("created_at") WHERE "order_bundles"."sent_at" is null;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_bundle_id_order_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."order_bundles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_bundle_idx" ON "orders" USING btree ("bundle_id");