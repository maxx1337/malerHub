CREATE TABLE "training_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"interval_months" integer,
	"due_on" date NOT NULL,
	"due_set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_for" date,
	"reminded_for" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_assignments_user_topic_uq" UNIQUE("user_id","topic_id"),
	CONSTRAINT "training_assignments_interval_ck" CHECK ("training_assignments"."interval_months" between 1 and 24)
);
--> statement-breakpoint
ALTER TABLE "training_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"byte_size" integer NOT NULL,
	"launch_path" text,
	"file_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_packages_size_ck" CHECK ("training_packages"."byte_size" between 1 and 157286400),
	CONSTRAINT "training_packages_ready_ck" CHECK ("training_packages"."status" <> 'ready' or ("training_packages"."launch_path" is not null and "training_packages"."file_count" > 0))
);
--> statement-breakpoint
ALTER TABLE "training_packages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"body" text NOT NULL,
	"answer" text,
	"resolved_at" timestamp with time zone,
	"answer_notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_questions_body_ck" CHECK (char_length("training_questions"."body") between 1 and 1000),
	CONSTRAINT "training_questions_answer_ck" CHECK (char_length("training_questions"."answer") <= 2000 and ("training_questions"."answer" is null or "training_questions"."resolved_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "training_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"passed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"talk_required" boolean NOT NULL,
	"paper_required" boolean NOT NULL,
	"talk_id" uuid,
	"signed_at" timestamp with time zone,
	"signature_kind" text,
	"signature_png" text,
	"paper_filed_on" date,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_records_signed_ck" CHECK (("training_records"."signed_at" is null and "training_records"."signature_kind" is null and "training_records"."signature_png" is null) or ("training_records"."signed_at" is not null and "training_records"."signature_kind" is not null and (not "training_records"."talk_required" or "training_records"."talk_id" is not null))),
	CONSTRAINT "training_records_signature_ck" CHECK (("training_records"."signature_kind" = 'drawn') = ("training_records"."signature_png" is not null) and char_length("training_records"."signature_png") <= 140000)
);
--> statement-breakpoint
ALTER TABLE "training_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_talks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"held_on" date NOT NULL,
	"instructor_user_id" uuid,
	"instructor_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_talks_once_uq" UNIQUE("user_id","topic_id","held_on"),
	CONSTRAINT "training_talks_not_self_ck" CHECK ("training_talks"."instructor_user_id" <> "training_talks"."user_id")
);
--> statement-breakpoint
ALTER TABLE "training_talks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"interval_months" integer DEFAULT 12 NOT NULL,
	"hazardous" boolean DEFAULT false NOT NULL,
	"talk_required" boolean DEFAULT true NOT NULL,
	"paper_required" boolean DEFAULT false NOT NULL,
	"video_url" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_topics_title_ck" CHECK (char_length("training_topics"."title") between 1 and 120),
	CONSTRAINT "training_topics_interval_ck" CHECK ("training_topics"."interval_months" between 1 and 24),
	CONSTRAINT "training_topics_hazardous_ck" CHECK (not "training_topics"."hazardous" or "training_topics"."talk_required"),
	CONSTRAINT "training_topics_video_ck" CHECK (starts_with("training_topics"."video_url", 'https://') and char_length("training_topics"."video_url") <= 500)
);
--> statement-breakpoint
ALTER TABLE "training_topics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "training_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"title" text NOT NULL,
	"kind" text DEFAULT 'quiz' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"package_id" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_versions_title_ck" CHECK (char_length("training_versions"."title") between 1 and 120),
	CONSTRAINT "training_versions_body_ck" CHECK (char_length("training_versions"."body") <= 20000),
	CONSTRAINT "training_versions_published_ck" CHECK ("training_versions"."published_at" is null or (char_length(btrim("training_versions"."body")) > 0 and (("training_versions"."kind" = 'quiz' and jsonb_array_length("training_versions"."questions") > 0) or ("training_versions"."kind" = 'scorm' and "training_versions"."package_id" is not null))))
);
--> statement-breakpoint
ALTER TABLE "training_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "role_permissions" DROP CONSTRAINT "role_permissions_permission_ck";--> statement-breakpoint
ALTER TABLE "user_permissions" DROP CONSTRAINT "user_permissions_permission_ck";--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_topic_id_training_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."training_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_packages" ADD CONSTRAINT "training_packages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_questions" ADD CONSTRAINT "training_questions_topic_id_training_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."training_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_topic_id_training_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."training_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_version_id_training_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."training_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_talk_id_training_talks_id_fk" FOREIGN KEY ("talk_id") REFERENCES "public"."training_talks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_talks" ADD CONSTRAINT "training_talks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_talks" ADD CONSTRAINT "training_talks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_talks" ADD CONSTRAINT "training_talks_topic_id_training_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."training_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_talks" ADD CONSTRAINT "training_talks_instructor_user_id_users_id_fk" FOREIGN KEY ("instructor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_topics" ADD CONSTRAINT "training_topics_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_versions" ADD CONSTRAINT "training_versions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_versions" ADD CONSTRAINT "training_versions_topic_id_training_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."training_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_versions" ADD CONSTRAINT "training_versions_package_id_training_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."training_packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_assignments_tenant_topic_idx" ON "training_assignments" USING btree ("tenant_id","topic_id");--> statement-breakpoint
CREATE INDEX "training_packages_tenant_idx" ON "training_packages" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "training_questions_tenant_idx" ON "training_questions" USING btree ("tenant_id","topic_id");--> statement-breakpoint
CREATE INDEX "training_records_tenant_idx" ON "training_records" USING btree ("tenant_id","topic_id","user_id");--> statement-breakpoint
CREATE INDEX "training_records_version_idx" ON "training_records" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_records_one_open_uq" ON "training_records" USING btree ("user_id","topic_id") WHERE "training_records"."signed_at" is null and "training_records"."cancelled_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "training_records_talk_uq" ON "training_records" USING btree ("talk_id") WHERE "training_records"."cancelled_at" is null;--> statement-breakpoint
CREATE INDEX "training_talks_tenant_idx" ON "training_talks" USING btree ("tenant_id","topic_id","user_id");--> statement-breakpoint
CREATE INDEX "training_topics_tenant_idx" ON "training_topics" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "training_versions_topic_idx" ON "training_versions" USING btree ("tenant_id","topic_id");--> statement-breakpoint
CREATE INDEX "training_versions_package_idx" ON "training_versions" USING btree ("package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_versions_one_draft_uq" ON "training_versions" USING btree ("topic_id") WHERE "training_versions"."published_at" is null;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_ck" CHECK ("role_permissions"."permission" in ('reports.view', 'reports.manage', 'announcements.manage', 'license.view', 'license.manage', 'license.review', 'training.view', 'training.manage', 'training.instruct'));--> statement-breakpoint
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_permission_ck" CHECK ("user_permissions"."permission" in ('reports.view', 'reports.manage', 'announcements.manage', 'license.view', 'license.manage', 'license.review', 'training.view', 'training.manage', 'training.instruct'));--> statement-breakpoint
CREATE POLICY "training_assignments_select" ON "training_assignments" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_assignments"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office', 'management') or app_has_grant('training.view')) or "training_assignments"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "training_assignments_insert" ON "training_assignments" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_assignments"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and exists (select 1 from users u where u.id = "training_assignments"."user_id" and u.tenant_id = app_current_tenant_id()) and exists (select 1 from training_topics tt where tt.id = "training_assignments"."topic_id"));--> statement-breakpoint
CREATE POLICY "training_assignments_update" ON "training_assignments" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_assignments"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage'))) WITH CHECK ("training_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_assignments_delete" ON "training_assignments" AS PERMISSIVE FOR DELETE TO "app_user" USING ("training_assignments"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')));--> statement-breakpoint
CREATE POLICY "training_assignments_select_job" ON "training_assignments" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_assignments_update_job" ON "training_assignments" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("training_assignments"."tenant_id" = app_current_tenant_id()) WITH CHECK ("training_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_packages_select" ON "training_packages" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_packages"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office', 'management') or app_has_grant('training.view')) or exists (
        select 1 from training_versions v where v.package_id = "training_packages"."id" and v.published_at is not null
      )));--> statement-breakpoint
CREATE POLICY "training_packages_insert" ON "training_packages" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_packages"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_packages"."status" = 'uploading');--> statement-breakpoint
CREATE POLICY "training_packages_update" ON "training_packages" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_packages"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_packages"."status" <> 'deleting') WITH CHECK ("training_packages"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_packages_select_job" ON "training_packages" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_packages"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_packages_delete_job" ON "training_packages" AS PERMISSIVE FOR DELETE TO "job_service" USING ("training_packages"."tenant_id" = app_current_tenant_id() and ("training_packages"."status" = 'deleting' or ("training_packages"."status" = 'uploading' and "training_packages"."created_at" < now() - interval '1 day')));--> statement-breakpoint
CREATE POLICY "training_questions_select" ON "training_questions" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_questions"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office') or app_has_grant('training.instruct')) or "training_questions"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "training_questions_insert" ON "training_questions" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_questions"."tenant_id" = app_current_tenant_id() and "training_questions"."user_id" = app_current_user_id() and "training_questions"."resolved_at" is null and exists (select 1 from training_assignments a where a.topic_id = "training_questions"."topic_id" and a.user_id = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "training_questions_update" ON "training_questions" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_questions"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.instruct')) and "training_questions"."resolved_at" is null) WITH CHECK ("training_questions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_questions_select_job" ON "training_questions" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_questions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_questions_update_job" ON "training_questions" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("training_questions"."tenant_id" = app_current_tenant_id()) WITH CHECK ("training_questions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_questions_delete_job" ON "training_questions" AS PERMISSIVE FOR DELETE TO "job_service" USING ("training_questions"."tenant_id" = app_current_tenant_id() and "training_questions"."resolved_at" < now() - interval '30 days');--> statement-breakpoint
CREATE POLICY "training_records_select" ON "training_records" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_records"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office', 'management') or app_has_grant('training.view')) or "training_records"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "training_records_insert" ON "training_records" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_records"."tenant_id" = app_current_tenant_id() and "training_records"."user_id" = app_current_user_id() and "training_records"."signed_at" is null and "training_records"."cancelled_at" is null and exists (select 1 from training_assignments a where a.topic_id = "training_records"."topic_id" and a.user_id = app_current_user_id()) and exists (
        select 1 from training_versions v
        where v.id = "training_records"."version_id" and v.topic_id = "training_records"."topic_id" and v.published_at is not null
      ));--> statement-breakpoint
CREATE POLICY "training_records_sign" ON "training_records" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_records"."tenant_id" = app_current_tenant_id() and "training_records"."user_id" = app_current_user_id() and "training_records"."signed_at" is null and "training_records"."cancelled_at" is null) WITH CHECK ("training_records"."tenant_id" = app_current_tenant_id() and "training_records"."user_id" = app_current_user_id() and "training_records"."signed_at" is not null and "training_records"."cancelled_at" is null and ("training_records"."talk_id" is null or exists (
        select 1 from training_talks k
        where k.id = "training_records"."talk_id" and k.user_id = "training_records"."user_id" and k.topic_id = "training_records"."topic_id"
      )));--> statement-breakpoint
CREATE POLICY "training_records_manage" ON "training_records" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_records"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_records"."signed_at" is not null and "training_records"."cancelled_at" is null) WITH CHECK ("training_records"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_records"."signed_at" is not null);--> statement-breakpoint
CREATE POLICY "training_records_select_job" ON "training_records" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_records"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_records_delete_job" ON "training_records" AS PERMISSIVE FOR DELETE TO "job_service" USING ("training_records"."tenant_id" = app_current_tenant_id() and ("training_records"."signed_at" < now() - interval '3 years' or ("training_records"."signed_at" is null and "training_records"."passed_at" < now() - interval '1 year')));--> statement-breakpoint
CREATE POLICY "training_talks_select" ON "training_talks" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_talks"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office', 'management') or app_has_grant('training.view')) or "training_talks"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "training_talks_insert" ON "training_talks" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_talks"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.instruct')) and "training_talks"."instructor_user_id" = app_current_user_id() and "training_talks"."user_id" <> app_current_user_id() and exists (select 1 from users u where u.id = "training_talks"."user_id" and u.tenant_id = app_current_tenant_id()) and exists (select 1 from training_topics tt where tt.id = "training_talks"."topic_id"));--> statement-breakpoint
CREATE POLICY "training_talks_delete" ON "training_talks" AS PERMISSIVE FOR DELETE TO "app_user" USING ("training_talks"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.instruct')) and "training_talks"."instructor_user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "training_talks_select_job" ON "training_talks" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_talks"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_talks_delete_job" ON "training_talks" AS PERMISSIVE FOR DELETE TO "job_service" USING ("training_talks"."tenant_id" = app_current_tenant_id() and "training_talks"."held_on" < (now() - interval '3 years')::date);--> statement-breakpoint
CREATE POLICY "training_topics_select" ON "training_topics" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_topics"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office', 'management') or app_has_grant('training.view')) or exists (select 1 from training_assignments a where a.topic_id = "training_topics"."id" and a.user_id = app_current_user_id()) or (exists (select 1 from training_records r where r.topic_id = "training_topics"."id" and r.user_id = app_current_user_id())
    or exists (select 1 from training_talks k where k.topic_id = "training_topics"."id" and k.user_id = app_current_user_id())
    or exists (select 1 from training_questions q where q.topic_id = "training_topics"."id" and q.user_id = app_current_user_id()))));--> statement-breakpoint
CREATE POLICY "training_topics_insert" ON "training_topics" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_topics"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')));--> statement-breakpoint
CREATE POLICY "training_topics_update" ON "training_topics" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_topics"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage'))) WITH CHECK ("training_topics"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_topics_delete" ON "training_topics" AS PERMISSIVE FOR DELETE TO "app_user" USING ("training_topics"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')));--> statement-breakpoint
CREATE POLICY "training_topics_select_job" ON "training_topics" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_topics"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_versions_select" ON "training_versions" AS PERMISSIVE FOR SELECT TO "app_user" USING ("training_versions"."tenant_id" = app_current_tenant_id() and ((app_current_role() in ('admin', 'office', 'management') or app_has_grant('training.view')) or ("training_versions"."published_at" is not null and (exists (select 1 from training_assignments a where a.topic_id = "training_versions"."topic_id" and a.user_id = app_current_user_id()) or exists (select 1 from training_records r where r.version_id = "training_versions"."id" and r.user_id = app_current_user_id())))));--> statement-breakpoint
CREATE POLICY "training_versions_insert" ON "training_versions" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("training_versions"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_versions"."published_at" is null and exists (select 1 from training_topics tt where tt.id = "training_versions"."topic_id"));--> statement-breakpoint
CREATE POLICY "training_versions_update" ON "training_versions" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("training_versions"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_versions"."published_at" is null) WITH CHECK ("training_versions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "training_versions_delete" ON "training_versions" AS PERMISSIVE FOR DELETE TO "app_user" USING ("training_versions"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or app_has_grant('training.manage')) and "training_versions"."published_at" is null);--> statement-breakpoint
CREATE POLICY "training_versions_select_job" ON "training_versions" AS PERMISSIVE FOR SELECT TO "job_service" USING ("training_versions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
ALTER POLICY "users_select" ON "users" TO app_user USING ("users"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office', 'management') or "users"."id" = app_current_user_id() or app_has_grant('reports.view') or app_has_grant('license.view') or app_has_grant('training.view')));