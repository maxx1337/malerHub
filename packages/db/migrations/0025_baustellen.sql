CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"number" text NOT NULL,
	"name" text NOT NULL,
	"street" text,
	"postal_code" text,
	"city" text,
	"customer_external_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"start_date" date,
	"end_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_runs" ADD COLUMN "applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_tenant_external_idx" ON "customers" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sites_tenant_external_idx" ON "sites" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE INDEX "sites_tenant_active_number_idx" ON "sites" USING btree ("tenant_id","active","number");--> statement-breakpoint
CREATE POLICY "import_runs_select_job" ON "import_runs" AS PERMISSIVE FOR SELECT TO "job_service" USING ("import_runs"."tenant_id" = app_current_tenant_id() and "import_runs"."status" = 'complete');--> statement-breakpoint
CREATE POLICY "import_runs_update_job" ON "import_runs" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("import_runs"."tenant_id" = app_current_tenant_id() and "import_runs"."status" = 'complete') WITH CHECK ("import_runs"."tenant_id" = app_current_tenant_id() and "import_runs"."status" = 'complete');--> statement-breakpoint
CREATE POLICY "import_staging_rows_select_job" ON "import_staging_rows" AS PERMISSIVE FOR SELECT TO "job_service" USING ("import_staging_rows"."tenant_id" = app_current_tenant_id() and exists (select 1 from import_runs r where r.id = "import_staging_rows"."import_run_id" and r.status = 'complete'));--> statement-breakpoint
CREATE POLICY "customers_select_office" ON "customers" AS PERMISSIVE FOR SELECT TO "app_user" USING ("customers"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "customers_select_job" ON "customers" AS PERMISSIVE FOR SELECT TO "job_service" USING ("customers"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "customers_insert_job" ON "customers" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("customers"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "customers_update_job" ON "customers" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("customers"."tenant_id" = app_current_tenant_id()) WITH CHECK ("customers"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "customers_delete_job" ON "customers" AS PERMISSIVE FOR DELETE TO "job_service" USING ("customers"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "sites_select_office" ON "sites" AS PERMISSIVE FOR SELECT TO "app_user" USING ("sites"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "sites_select_worker" ON "sites" AS PERMISSIVE FOR SELECT TO "app_user" USING ("sites"."tenant_id" = app_current_tenant_id() and app_current_role() in ('worker') and "sites"."active");--> statement-breakpoint
CREATE POLICY "sites_select_job" ON "sites" AS PERMISSIVE FOR SELECT TO "job_service" USING ("sites"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "sites_insert_job" ON "sites" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("sites"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "sites_update_job" ON "sites" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("sites"."tenant_id" = app_current_tenant_id()) WITH CHECK ("sites"."tenant_id" = app_current_tenant_id());