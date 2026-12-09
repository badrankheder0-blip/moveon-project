CREATE TABLE "insurance_application_branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_application_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_application_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"field" text NOT NULL,
	"row_id" uuid,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"uploaded_by" uuid,
	"uploader_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_application_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_application_prior_insurance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_application_vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_application_warehouses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"company_name" text DEFAULT '' NOT NULL,
	"products" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insurance_applications_status_valid" CHECK ("insurance_applications"."status" in ('draft', 'submitted', 'accepted', 'declined'))
);
--> statement-breakpoint
ALTER TABLE "insurance_application_branches" ADD CONSTRAINT "insurance_application_branches_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_claims" ADD CONSTRAINT "insurance_application_claims_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_files" ADD CONSTRAINT "insurance_application_files_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_files" ADD CONSTRAINT "insurance_application_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_locations" ADD CONSTRAINT "insurance_application_locations_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_prior_insurance" ADD CONSTRAINT "insurance_application_prior_insurance_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_vehicles" ADD CONSTRAINT "insurance_application_vehicles_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_application_warehouses" ADD CONSTRAINT "insurance_application_warehouses_application_id_insurance_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."insurance_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_applications" ADD CONSTRAINT "insurance_applications_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_applications" ADD CONSTRAINT "insurance_applications_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "insurance_application_branches_application_idx" ON "insurance_application_branches" USING btree ("application_id","sort_order");--> statement-breakpoint
CREATE INDEX "insurance_application_claims_application_idx" ON "insurance_application_claims" USING btree ("application_id","sort_order");--> statement-breakpoint
CREATE INDEX "insurance_application_files_application_idx" ON "insurance_application_files" USING btree ("application_id","field");--> statement-breakpoint
CREATE INDEX "insurance_application_locations_application_idx" ON "insurance_application_locations" USING btree ("application_id","sort_order");--> statement-breakpoint
CREATE INDEX "insurance_application_prior_insurance_application_idx" ON "insurance_application_prior_insurance" USING btree ("application_id","sort_order");--> statement-breakpoint
CREATE INDEX "insurance_application_vehicles_application_idx" ON "insurance_application_vehicles" USING btree ("application_id","sort_order");--> statement-breakpoint
CREATE INDEX "insurance_application_warehouses_application_idx" ON "insurance_application_warehouses" USING btree ("application_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "insurance_applications_number_idx" ON "insurance_applications" USING btree ("number");--> statement-breakpoint
CREATE INDEX "insurance_applications_status_idx" ON "insurance_applications" USING btree ("status","updated_at");