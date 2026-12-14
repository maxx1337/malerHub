CREATE TABLE "license_check_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"check_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"side" text NOT NULL,
	"storage_key" text NOT NULL,
	"byte_size" integer NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"discarded_at" timestamp with time zone,
	CONSTRAINT "license_check_photos_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "license_check_photos_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "license_check_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "license_check_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"responsible_user_id" uuid,
	"interval_months" integer DEFAULT 6 NOT NULL,
	"first_reminder_days" integer DEFAULT 3 NOT NULL,
	"second_reminder_days" integer DEFAULT 7 NOT NULL,
	"escalation_days" integer DEFAULT 10 NOT NULL,
	"expiry_warning_days" integer DEFAULT 30 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "license_check_settings_interval_ck" CHECK ("license_check_settings"."interval_months" between 1 and 24),
	CONSTRAINT "license_check_settings_days_ck" CHECK ("license_check_settings"."first_reminder_days" > 0 and "license_check_settings"."second_reminder_days" > "license_check_settings"."first_reminder_days" and "license_check_settings"."escalation_days" > "license_check_settings"."second_reminder_days" and "license_check_settings"."expiry_warning_days" between 1 and 365)
);
--> statement-breakpoint
ALTER TABLE "license_check_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "license_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_at" timestamp with time zone,
	"first_reminder_at" timestamp with time zone,
	"second_reminder_at" timestamp with time zone,
	"escalated_at" timestamp with time zone,
	"expiry_warned_at" timestamp with time zone,
	"rejection_reason" text,
	"rejected_at" timestamp with time zone,
	"rejection_notified_at" timestamp with time zone,
	"checked_on" date,
	"reviewer_user_id" uuid,
	"reviewer_name" text,
	"license_classes" text[],
	"license_expires_on" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "license_checks_approved_ck" CHECK ("license_checks"."status" <> 'approved' or ("license_checks"."checked_on" is not null and "license_checks"."reviewer_name" is not null and "license_checks"."license_classes" is not null))
);
--> statement-breakpoint
ALTER TABLE "license_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "license_drivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"required_classes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "license_drivers_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "license_drivers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "license_check_photos" ADD CONSTRAINT "license_check_photos_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_check_photos" ADD CONSTRAINT "license_check_photos_check_id_license_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."license_checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_check_photos" ADD CONSTRAINT "license_check_photos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_check_settings" ADD CONSTRAINT "license_check_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_check_settings" ADD CONSTRAINT "license_check_settings_responsible_user_id_users_id_fk" FOREIGN KEY ("responsible_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_checks" ADD CONSTRAINT "license_checks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_checks" ADD CONSTRAINT "license_checks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_checks" ADD CONSTRAINT "license_checks_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_drivers" ADD CONSTRAINT "license_drivers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "license_drivers" ADD CONSTRAINT "license_drivers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "license_check_photos_check_idx" ON "license_check_photos" USING btree ("check_id");--> statement-breakpoint
CREATE INDEX "license_check_photos_discarded_idx" ON "license_check_photos" USING btree ("tenant_id") WHERE "license_check_photos"."discarded_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "license_check_photos_side_uq" ON "license_check_photos" USING btree ("check_id","side") WHERE "license_check_photos"."discarded_at" is null;--> statement-breakpoint
CREATE INDEX "license_checks_tenant_user_idx" ON "license_checks" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "license_checks_one_open_uq" ON "license_checks" USING btree ("user_id") WHERE "license_checks"."status" = 'open';--> statement-breakpoint
CREATE INDEX "license_drivers_tenant_idx" ON "license_drivers" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "invitations_select_expired_job" ON "invitations" AS PERMISSIVE FOR SELECT TO "job_service" USING ("invitations"."tenant_id" = app_current_tenant_id() and "invitations"."used_at" is null and "invitations"."expires_at" < now());--> statement-breakpoint
CREATE POLICY "invitations_delete_expired_job" ON "invitations" AS PERMISSIVE FOR DELETE TO "job_service" USING ("invitations"."tenant_id" = app_current_tenant_id() and "invitations"."used_at" is null and "invitations"."expires_at" < now());--> statement-breakpoint
CREATE POLICY "push_subscriptions_select_job" ON "push_subscriptions" AS PERMISSIVE FOR SELECT TO "job_service" USING ("push_subscriptions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "push_subscriptions_delete_job" ON "push_subscriptions" AS PERMISSIVE FOR DELETE TO "job_service" USING ("push_subscriptions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "sessions_select_expired_job" ON "sessions" AS PERMISSIVE FOR SELECT TO "job_service" USING ("sessions"."tenant_id" = app_current_tenant_id() and "sessions"."expires_at" < now());--> statement-breakpoint
CREATE POLICY "sessions_delete_expired_job" ON "sessions" AS PERMISSIVE FOR DELETE TO "job_service" USING ("sessions"."tenant_id" = app_current_tenant_id() and "sessions"."expires_at" < now());--> statement-breakpoint
CREATE POLICY "tenants_select_job" ON "tenants" AS PERMISSIVE FOR SELECT TO "job_service" USING (true);--> statement-breakpoint
CREATE POLICY "users_select_job" ON "users" AS PERMISSIVE FOR SELECT TO "job_service" USING ("users"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_check_photos_select" ON "license_check_photos" AS PERMISSIVE FOR SELECT TO "app_user" USING ("license_check_photos"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or "license_check_photos"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "license_check_photos_insert_own" ON "license_check_photos" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("license_check_photos"."tenant_id" = app_current_tenant_id() and "license_check_photos"."user_id" = app_current_user_id() and "license_check_photos"."discarded_at" is null and exists (
        select 1 from license_checks c
        where c.id = "license_check_photos"."check_id" and c.user_id = app_current_user_id() and c.status = 'open'
      ));--> statement-breakpoint
CREATE POLICY "license_check_photos_update" ON "license_check_photos" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("license_check_photos"."tenant_id" = app_current_tenant_id() and "license_check_photos"."discarded_at" is null and (app_current_role() in ('admin', 'office') or "license_check_photos"."user_id" = app_current_user_id())) WITH CHECK ("license_check_photos"."tenant_id" = app_current_tenant_id() and "license_check_photos"."discarded_at" is not null);--> statement-breakpoint
CREATE POLICY "license_check_photos_delete" ON "license_check_photos" AS PERMISSIVE FOR DELETE TO "app_user" USING ("license_check_photos"."tenant_id" = app_current_tenant_id() and "license_check_photos"."discarded_at" is not null and (app_current_role() in ('admin', 'office') or "license_check_photos"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "license_check_photos_select_job" ON "license_check_photos" AS PERMISSIVE FOR SELECT TO "job_service" USING ("license_check_photos"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_check_photos_delete_job" ON "license_check_photos" AS PERMISSIVE FOR DELETE TO "job_service" USING ("license_check_photos"."tenant_id" = app_current_tenant_id() and "license_check_photos"."discarded_at" is not null);--> statement-breakpoint
CREATE POLICY "license_check_settings_select" ON "license_check_settings" AS PERMISSIVE FOR SELECT TO "app_user" USING ("license_check_settings"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "license_check_settings_insert" ON "license_check_settings" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("license_check_settings"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "license_check_settings_update" ON "license_check_settings" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("license_check_settings"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office')) WITH CHECK ("license_check_settings"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_check_settings_select_job" ON "license_check_settings" AS PERMISSIVE FOR SELECT TO "job_service" USING ("license_check_settings"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_checks_select" ON "license_checks" AS PERMISSIVE FOR SELECT TO "app_user" USING ("license_checks"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office', 'management') or "license_checks"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "license_checks_insert" ON "license_checks" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("license_checks"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office') and "license_checks"."status" = 'open');--> statement-breakpoint
CREATE POLICY "license_checks_update" ON "license_checks" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("license_checks"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office') and "license_checks"."user_id" <> app_current_user_id()) WITH CHECK ("license_checks"."tenant_id" = app_current_tenant_id() and "license_checks"."user_id" <> app_current_user_id());--> statement-breakpoint
CREATE POLICY "license_checks_delete" ON "license_checks" AS PERMISSIVE FOR DELETE TO "app_user" USING ("license_checks"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office') and "license_checks"."status" = 'open');--> statement-breakpoint
CREATE POLICY "license_checks_select_job" ON "license_checks" AS PERMISSIVE FOR SELECT TO "job_service" USING ("license_checks"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_checks_insert_job" ON "license_checks" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("license_checks"."tenant_id" = app_current_tenant_id() and "license_checks"."status" = 'open');--> statement-breakpoint
CREATE POLICY "license_checks_update_job" ON "license_checks" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("license_checks"."tenant_id" = app_current_tenant_id()) WITH CHECK ("license_checks"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_drivers_select" ON "license_drivers" AS PERMISSIVE FOR SELECT TO "app_user" USING ("license_drivers"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office', 'management') or "license_drivers"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "license_drivers_insert" ON "license_drivers" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("license_drivers"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "license_drivers_update" ON "license_drivers" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("license_drivers"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office')) WITH CHECK ("license_drivers"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "license_drivers_delete" ON "license_drivers" AS PERMISSIVE FOR DELETE TO "app_user" USING ("license_drivers"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "license_drivers_select_job" ON "license_drivers" AS PERMISSIVE FOR SELECT TO "job_service" USING ("license_drivers"."tenant_id" = app_current_tenant_id());