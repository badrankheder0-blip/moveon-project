CREATE TABLE "order_quote_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"data" "bytea" NOT NULL,
	"mail" jsonb NOT NULL,
	"sent_at" timestamp with time zone,
	"send_after" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_quote_documents" ADD CONSTRAINT "order_quote_documents_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_quote_documents_order_idx" ON "order_quote_documents" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "order_quote_documents_pending_idx" ON "order_quote_documents" USING btree ("send_after") WHERE "order_quote_documents"."sent_at" is null and "order_quote_documents"."send_after" is not null;