CREATE TABLE "entra_configs" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"directory_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_enc" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entra_configs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entra_configs" ADD CONSTRAINT "entra_configs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "entra_configs_select_auth_service" ON "entra_configs" AS PERMISSIVE FOR SELECT TO "auth_service" USING (true);--> statement-breakpoint
CREATE POLICY "entra_configs_select_admin" ON "entra_configs" AS PERMISSIVE FOR SELECT TO "app_user" USING ("entra_configs"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));