-- The job day as the team records it on the crew page: the checklist ticked
-- off, and the customer's signature on handover. One row per order.
CREATE TABLE "order_job_reports" (
	"order_id" uuid PRIMARY KEY NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
	"checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"signature" bytea,
	"signed_name" text,
	"signed_at" timestamp with time zone,
	"signed_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
