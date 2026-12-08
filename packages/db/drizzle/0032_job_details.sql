ALTER TYPE "public"."employment_type" ADD VALUE 'working_student';--> statement-breakpoint
ALTER TYPE "public"."employment_type" ADD VALUE 'apprenticeship';--> statement-breakpoint
ALTER TYPE "public"."employment_type" ADD VALUE 'internship';--> statement-breakpoint
ALTER TYPE "public"."employment_type" ADD VALUE 'freelance';--> statement-breakpoint
ALTER TABLE "job_applications" ADD COLUMN "status" text DEFAULT 'received' NOT NULL;--> statement-breakpoint
ALTER TABLE "job_applications" ADD COLUMN "interview_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "job_applications" ADD COLUMN "notes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "start_now" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "weekly_hours" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "working_times" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "salary_min" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "salary_max" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "salary_unit" text DEFAULT 'hour' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "contract_kind" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "contract_months" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "openings" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "experience_years" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "licences" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "languages" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "benefits" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "apply_by" date;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "cv_required" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "contact_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "contact_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "contact_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "paused_until" date;--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_status_valid" CHECK ("job_applications"."status" in ('received', 'reviewing', 'interview', 'offer', 'hired', 'rejected'));--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_salary_unit_valid" CHECK ("jobs"."salary_unit" in ('hour', 'month', 'year'));--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_contract_kind_valid" CHECK ("jobs"."contract_kind" is null or "jobs"."contract_kind" in ('permanent', 'fixed_term'));