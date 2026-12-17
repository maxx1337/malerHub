CREATE TABLE "push_quiet_hours" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"start_minute" integer DEFAULT 1200 NOT NULL,
	"end_minute" integer DEFAULT 360 NOT NULL,
	"weekends" boolean DEFAULT true NOT NULL,
	"held_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_quiet_hours_minutes_ck" CHECK ("push_quiet_hours"."start_minute" between 0 and 1439 and "push_quiet_hours"."end_minute" between 0 and 1439)
);
--> statement-breakpoint
ALTER TABLE "push_quiet_hours" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "push_quiet_hours" ADD CONSTRAINT "push_quiet_hours_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_quiet_hours" ADD CONSTRAINT "push_quiet_hours_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_quiet_hours_tenant_idx" ON "push_quiet_hours" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "push_quiet_hours_select_own" ON "push_quiet_hours" AS PERMISSIVE FOR SELECT TO "app_user" USING ("push_quiet_hours"."tenant_id" = app_current_tenant_id() and "push_quiet_hours"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "push_quiet_hours_insert_own" ON "push_quiet_hours" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("push_quiet_hours"."tenant_id" = app_current_tenant_id() and "push_quiet_hours"."user_id" = app_current_user_id() and "push_quiet_hours"."held_at" is null);--> statement-breakpoint
CREATE POLICY "push_quiet_hours_update_own" ON "push_quiet_hours" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("push_quiet_hours"."tenant_id" = app_current_tenant_id() and "push_quiet_hours"."user_id" = app_current_user_id()) WITH CHECK ("push_quiet_hours"."tenant_id" = app_current_tenant_id() and "push_quiet_hours"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "push_quiet_hours_select_job" ON "push_quiet_hours" AS PERMISSIVE FOR SELECT TO "job_service" USING ("push_quiet_hours"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "push_quiet_hours_insert_job" ON "push_quiet_hours" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("push_quiet_hours"."tenant_id" = app_current_tenant_id() and exists (select 1 from users u where u.id = "push_quiet_hours"."user_id" and u.tenant_id = app_current_tenant_id()));--> statement-breakpoint
CREATE POLICY "push_quiet_hours_update_job" ON "push_quiet_hours" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("push_quiet_hours"."tenant_id" = app_current_tenant_id()) WITH CHECK ("push_quiet_hours"."tenant_id" = app_current_tenant_id());