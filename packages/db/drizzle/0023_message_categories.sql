CREATE TABLE "message_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "name" jsonb;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "trigger" text DEFAULT 'booking_confirmed' NOT NULL;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "is_system" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The four built-in categories, with the ids messages.defaults.ts names
-- (SYSTEM_CATEGORY_IDS). Built-in categories can be renamed, never deleted.
INSERT INTO "message_categories" ("id", "name", "sort_order", "is_system") VALUES
	('a1c0f5e2-6b1d-4c7e-9a10-000000000001', '{"de":"Buchung","en":"Booking","ar":"الحجز","tr":"Rezervasyon"}'::jsonb, 1, true),
	('a1c0f5e2-6b1d-4c7e-9a10-000000000002', '{"de":"Am Tag des Einsatzes","en":"Day of service","ar":"يوم الخدمة","tr":"Hizmet günü"}'::jsonb, 2, true),
	('a1c0f5e2-6b1d-4c7e-9a10-000000000003', '{"de":"Rechnungen & Zahlungen","en":"Invoices & payments","ar":"الفواتير والدفعات","tr":"Faturalar ve ödemeler"}'::jsonb, 3, true),
	('a1c0f5e2-6b1d-4c7e-9a10-000000000004', '{"de":"Nach dem Einsatz","en":"After the service","ar":"بعد الخدمة","tr":"Hizmetten sonra"}'::jsonb, 4, true)
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
-- The six built-in messages: their category, their fixed trigger and their
-- place in the list. Rows not written yet get the same from the code's
-- defaults when the screen first loads them.
UPDATE "message_templates" SET "is_system" = true, "category_id" = 'a1c0f5e2-6b1d-4c7e-9a10-000000000001', "trigger" = 'booking_confirmed', "sort_order" = 1 WHERE "key" = 'booking_confirmed';--> statement-breakpoint
UPDATE "message_templates" SET "is_system" = true, "category_id" = 'a1c0f5e2-6b1d-4c7e-9a10-000000000002', "trigger" = 'day_before', "sort_order" = 2 WHERE "key" = 'reminder';--> statement-breakpoint
UPDATE "message_templates" SET "is_system" = true, "category_id" = 'a1c0f5e2-6b1d-4c7e-9a10-000000000002', "trigger" = 'crew_on_way', "sort_order" = 3 WHERE "key" = 'crew_on_way';--> statement-breakpoint
UPDATE "message_templates" SET "is_system" = true, "category_id" = 'a1c0f5e2-6b1d-4c7e-9a10-000000000003', "trigger" = 'invoice_sent', "sort_order" = 4 WHERE "key" = 'invoice_sent';--> statement-breakpoint
UPDATE "message_templates" SET "is_system" = true, "category_id" = 'a1c0f5e2-6b1d-4c7e-9a10-000000000003', "trigger" = 'invoice_overdue', "sort_order" = 5 WHERE "key" = 'payment_reminder';--> statement-breakpoint
UPDATE "message_templates" SET "is_system" = true, "category_id" = 'a1c0f5e2-6b1d-4c7e-9a10-000000000004', "trigger" = 'after_service', "sort_order" = 6 WHERE "key" = 'review_request';
