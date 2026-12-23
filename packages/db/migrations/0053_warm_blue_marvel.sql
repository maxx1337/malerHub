CREATE TABLE "tenant_branding" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text,
	"short_name" text,
	"icon_background" text DEFAULT '#ffffff' NOT NULL,
	"icon_version" text,
	"logo_version" text,
	"logo_width" integer,
	"logo_height" integer,
	"address" text,
	"phone" text,
	"email" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_branding_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "tenant_branding_name_ck" CHECK (char_length("tenant_branding"."display_name") between 1 and 40),
	CONSTRAINT "tenant_branding_short_ck" CHECK (char_length("tenant_branding"."short_name") between 1 and 12),
	CONSTRAINT "tenant_branding_color_ck" CHECK ("tenant_branding"."icon_background" ~ '^#[0-9a-f]{6}$')
);
--> statement-breakpoint
ALTER TABLE "tenant_branding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenant_branding" ADD CONSTRAINT "tenant_branding_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "tenant_branding_select" ON "tenant_branding" AS PERMISSIVE FOR SELECT TO "app_user" USING ("tenant_branding"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_branding_insert" ON "tenant_branding" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("tenant_branding"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));--> statement-breakpoint
CREATE POLICY "tenant_branding_update" ON "tenant_branding" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("tenant_branding"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin')) WITH CHECK ("tenant_branding"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "tenant_branding_select_auth_service" ON "tenant_branding" AS PERMISSIVE FOR SELECT TO "auth_service" USING (true);--> statement-breakpoint
CREATE POLICY "tenant_branding_select_job" ON "tenant_branding" AS PERMISSIVE FOR SELECT TO "job_service" USING ("tenant_branding"."tenant_id" = app_current_tenant_id());