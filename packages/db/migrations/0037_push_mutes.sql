CREATE TABLE "push_mutes" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_mutes_user_id_topic_pk" PRIMARY KEY("user_id","topic"),
	CONSTRAINT "push_mutes_topic_ck" CHECK ("push_mutes"."topic" in ('reports-new', 'reports-done', 'announcements'))
);
--> statement-breakpoint
ALTER TABLE "push_mutes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "push_mutes" ADD CONSTRAINT "push_mutes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_mutes" ADD CONSTRAINT "push_mutes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_mutes_tenant_idx" ON "push_mutes" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "push_mutes_select_own" ON "push_mutes" AS PERMISSIVE FOR SELECT TO "app_user" USING ("push_mutes"."tenant_id" = app_current_tenant_id() and "push_mutes"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "push_mutes_insert_own" ON "push_mutes" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("push_mutes"."tenant_id" = app_current_tenant_id() and "push_mutes"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "push_mutes_delete_own" ON "push_mutes" AS PERMISSIVE FOR DELETE TO "app_user" USING ("push_mutes"."tenant_id" = app_current_tenant_id() and "push_mutes"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "push_mutes_select_job" ON "push_mutes" AS PERMISSIVE FOR SELECT TO "job_service" USING ("push_mutes"."tenant_id" = app_current_tenant_id());