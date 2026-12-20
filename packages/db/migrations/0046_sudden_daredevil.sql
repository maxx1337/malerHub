CREATE TABLE "reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"report_id" uuid,
	"remind_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminders_user_report_uq" UNIQUE("user_id","report_id"),
	CONSTRAINT "reminders_target_ck" CHECK (num_nonnulls("reminders"."report_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminders_tenant_remind_idx" ON "reminders" USING btree ("tenant_id","remind_at");--> statement-breakpoint
CREATE POLICY "reminders_select_own" ON "reminders" AS PERMISSIVE FOR SELECT TO "app_user" USING ("reminders"."tenant_id" = app_current_tenant_id() and "reminders"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "reminders_insert_own" ON "reminders" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("reminders"."tenant_id" = app_current_tenant_id() and "reminders"."user_id" = app_current_user_id() and exists (select 1 from reports r where r.id = "reminders"."report_id"));--> statement-breakpoint
CREATE POLICY "reminders_update_own" ON "reminders" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("reminders"."tenant_id" = app_current_tenant_id() and "reminders"."user_id" = app_current_user_id()) WITH CHECK ("reminders"."tenant_id" = app_current_tenant_id() and "reminders"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "reminders_delete_own" ON "reminders" AS PERMISSIVE FOR DELETE TO "app_user" USING ("reminders"."tenant_id" = app_current_tenant_id() and "reminders"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "reminders_select_job" ON "reminders" AS PERMISSIVE FOR SELECT TO "job_service" USING ("reminders"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "reminders_delete_job" ON "reminders" AS PERMISSIVE FOR DELETE TO "job_service" USING ("reminders"."tenant_id" = app_current_tenant_id());