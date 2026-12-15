CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"site_id" uuid,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"created_by" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"photo_key" text,
	"photo_byte_size" integer,
	"idempotency_key" uuid NOT NULL,
	"notified_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_photo_key_unique" UNIQUE("photo_key"),
	CONSTRAINT "reports_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "reports_text_ck" CHECK (char_length("reports"."text") between 1 and 1000),
	CONSTRAINT "reports_done_ck" CHECK (("reports"."status" = 'done') = ("reports"."done_at" is not null)),
	CONSTRAINT "reports_photo_ck" CHECK (("reports"."photo_key" is null) = ("reports"."photo_byte_size" is null))
);
--> statement-breakpoint
ALTER TABLE "reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reports_tenant_status_created_idx" ON "reports" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "reports_created_by_idx" ON "reports" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "reports_select" ON "reports" AS PERMISSIVE FOR SELECT TO "app_user" USING ("reports"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office', 'management') or "reports"."created_by" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "reports_insert_own" ON "reports" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("reports"."tenant_id" = app_current_tenant_id() and "reports"."created_by" = app_current_user_id() and "reports"."status" = 'open' and "reports"."notified_at" is null and ("reports"."site_id" is null or exists (select 1 from sites s where s.id = "reports"."site_id")));--> statement-breakpoint
CREATE POLICY "reports_update" ON "reports" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("reports"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office')) WITH CHECK ("reports"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "reports_select_job" ON "reports" AS PERMISSIVE FOR SELECT TO "job_service" USING ("reports"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "reports_update_job" ON "reports" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("reports"."tenant_id" = app_current_tenant_id()) WITH CHECK ("reports"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "reports_delete_job" ON "reports" AS PERMISSIVE FOR DELETE TO "job_service" USING ("reports"."tenant_id" = app_current_tenant_id() and "reports"."status" = 'done');