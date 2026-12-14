CREATE TABLE "tenant_domains" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"hostname" text NOT NULL,
	"verification_token" text NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_domains_hostname_unique" UNIQUE("hostname")
);
--> statement-breakpoint
ALTER TABLE "tenant_domains" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenant_domains" ADD CONSTRAINT "tenant_domains_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_domains_select_auth_service" ON "tenant_domains" AS PERMISSIVE FOR SELECT TO "auth_service" USING (true);--> statement-breakpoint
CREATE POLICY "tenant_domains_select_own" ON "tenant_domains" AS PERMISSIVE FOR SELECT TO "app_user", "job_service" USING ("tenant_domains"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_domains_select_operator" ON "tenant_domains" AS PERMISSIVE FOR SELECT TO "operator_service" USING ("tenant_domains"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_domains_insert_operator" ON "tenant_domains" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK ("tenant_domains"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_domains_update_operator" ON "tenant_domains" AS PERMISSIVE FOR UPDATE TO "operator_service" USING ("tenant_domains"."tenant_id" = app_current_tenant_id()) WITH CHECK ("tenant_domains"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_domains_delete_operator" ON "tenant_domains" AS PERMISSIVE FOR DELETE TO "operator_service" USING ("tenant_domains"."tenant_id" = app_current_tenant_id());