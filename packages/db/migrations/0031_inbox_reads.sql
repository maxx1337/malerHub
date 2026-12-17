CREATE TABLE "inbox_reads" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"inbox" text NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_reads_user_id_inbox_pk" PRIMARY KEY("user_id","inbox")
);
--> statement-breakpoint
ALTER TABLE "inbox_reads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inbox_reads" ADD CONSTRAINT "inbox_reads_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_reads" ADD CONSTRAINT "inbox_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inbox_reads_tenant_idx" ON "inbox_reads" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "inbox_reads_select_own" ON "inbox_reads" AS PERMISSIVE FOR SELECT TO "app_user" USING ("inbox_reads"."tenant_id" = app_current_tenant_id() and "inbox_reads"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "inbox_reads_insert_own" ON "inbox_reads" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("inbox_reads"."tenant_id" = app_current_tenant_id() and "inbox_reads"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "inbox_reads_update_own" ON "inbox_reads" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("inbox_reads"."tenant_id" = app_current_tenant_id() and "inbox_reads"."user_id" = app_current_user_id()) WITH CHECK ("inbox_reads"."tenant_id" = app_current_tenant_id() and "inbox_reads"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "inbox_reads_select_job" ON "inbox_reads" AS PERMISSIVE FOR SELECT TO "job_service" USING ("inbox_reads"."tenant_id" = app_current_tenant_id());