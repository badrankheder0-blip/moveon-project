ALTER TABLE "sales_quotes" ADD COLUMN "customer_user_id" uuid;--> statement-breakpoint
ALTER TABLE "sales_quotes" ADD COLUMN "request_reference" text;--> statement-breakpoint
ALTER TABLE "sales_quotes" ADD CONSTRAINT "sales_quotes_customer_user_id_users_id_fk" FOREIGN KEY ("customer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_quotes_customer_user_created_idx" ON "sales_quotes" USING btree ("customer_user_id","created_at");--> statement-breakpoint

-- Recover the account that actually submitted each older website request.
-- The contact email can belong to a different person, so it is not an ownership key.
WITH submissions AS (
  SELECT DISTINCT ON (audit.entity_id)
    quote.id AS quote_id,
    customer.id AS customer_id,
    substring(audit.changes FROM '"request"[[:space:]]*:[[:space:]]*"(ANF-[0-9]{4}-[0-9]{5})"') AS reference
  FROM audit_logs AS audit
  JOIN sales_quotes AS quote ON quote.id::text = audit.entity_id AND quote.source = 'website'
  LEFT JOIN users AS customer ON customer.id = audit.actor_id AND customer.role = 'customer'
  WHERE audit.entity_type = 'sales_quote'
    AND audit.action = 'sales_quote.created'
    AND audit.changes ~ '"request"[[:space:]]*:[[:space:]]*"ANF-[0-9]{4}-[0-9]{5}"'
  ORDER BY audit.entity_id, audit.created_at, audit.id
)
UPDATE sales_quotes AS quote
SET customer_user_id = submissions.customer_id, request_reference = submissions.reference
FROM submissions
WHERE quote.id = submissions.quote_id;
