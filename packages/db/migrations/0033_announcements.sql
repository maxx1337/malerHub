CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"expires_on" date,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcements_title_ck" CHECK (char_length("announcements"."title") between 1 and 120),
	CONSTRAINT "announcements_body_ck" CHECK (char_length("announcements"."body") between 1 and 4000)
);
--> statement-breakpoint
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcements_tenant_created_idx" ON "announcements" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE POLICY "announcements_select" ON "announcements" AS PERMISSIVE FOR SELECT TO "app_user" USING ("announcements"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcements_insert" ON "announcements" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("announcements"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office') and "announcements"."notified_at" is null);--> statement-breakpoint
CREATE POLICY "announcements_update" ON "announcements" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("announcements"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office')) WITH CHECK ("announcements"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcements_delete" ON "announcements" AS PERMISSIVE FOR DELETE TO "app_user" USING ("announcements"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "announcements_select_job" ON "announcements" AS PERMISSIVE FOR SELECT TO "job_service" USING ("announcements"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcements_update_job" ON "announcements" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("announcements"."tenant_id" = app_current_tenant_id()) WITH CHECK ("announcements"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "announcements_delete_job" ON "announcements" AS PERMISSIVE FOR DELETE TO "job_service" USING ("announcements"."tenant_id" = app_current_tenant_id() and "announcements"."expires_on" < (now() at time zone 'Europe/Berlin')::date);