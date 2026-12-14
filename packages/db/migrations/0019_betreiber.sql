CREATE TABLE "operator_passkeys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operator_id" uuid NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"aaguid" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "operator_passkeys_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
ALTER TABLE "operator_passkeys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "operator_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operator_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operator_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "operator_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "operators" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"email" text,
	"email_verified" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operators_invite_token_hash_unique" UNIQUE("invite_token_hash")
);
--> statement-breakpoint
ALTER TABLE "operators" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "operator_passkeys" ADD CONSTRAINT "operator_passkeys_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operator_sessions" ADD CONSTRAINT "operator_sessions_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "operator_passkeys_operator_idx" ON "operator_passkeys" USING btree ("operator_id");--> statement-breakpoint
CREATE INDEX "operator_sessions_operator_idx" ON "operator_sessions" USING btree ("operator_id");--> statement-breakpoint
CREATE POLICY "audit_log_insert_operator" ON "audit_log" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK ("audit_log"."tenant_id" = app_current_tenant_id() and "audit_log"."actor_user_id" is null and "audit_log"."details"->>'operatorId' = app_current_user_id()::text);--> statement-breakpoint
CREATE POLICY "entra_configs_select_operator" ON "entra_configs" AS PERMISSIVE FOR SELECT TO "operator_service" USING ("entra_configs"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "entra_configs_insert_operator" ON "entra_configs" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK ("entra_configs"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "entra_configs_update_operator" ON "entra_configs" AS PERMISSIVE FOR UPDATE TO "operator_service" USING ("entra_configs"."tenant_id" = app_current_tenant_id()) WITH CHECK ("entra_configs"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "import_api_keys_select_operator" ON "import_api_keys" AS PERMISSIVE FOR SELECT TO "operator_service" USING ("import_api_keys"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "import_api_keys_insert_operator" ON "import_api_keys" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK ("import_api_keys"."tenant_id" = app_current_tenant_id() and "import_api_keys"."revoked_at" is null);--> statement-breakpoint
CREATE POLICY "import_api_keys_update_operator" ON "import_api_keys" AS PERMISSIVE FOR UPDATE TO "operator_service" USING ("import_api_keys"."tenant_id" = app_current_tenant_id() and "import_api_keys"."revoked_at" is null) WITH CHECK ("import_api_keys"."tenant_id" = app_current_tenant_id() and "import_api_keys"."revoked_at" is not null);--> statement-breakpoint
CREATE POLICY "invitations_select_operator" ON "invitations" AS PERMISSIVE FOR SELECT TO "operator_service" USING ("invitations"."tenant_id" = app_current_tenant_id() and exists (
      select 1 from users u where u.id = "invitations"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key = 'admin'));--> statement-breakpoint
CREATE POLICY "invitations_insert_operator" ON "invitations" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK ("invitations"."tenant_id" = app_current_tenant_id() and exists (
      select 1 from users u where u.id = "invitations"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key = 'admin') and "invitations"."created_by" is null and "invitations"."used_at" is null);--> statement-breakpoint
CREATE POLICY "invitations_delete_operator" ON "invitations" AS PERMISSIVE FOR DELETE TO "operator_service" USING ("invitations"."tenant_id" = app_current_tenant_id() and exists (
      select 1 from users u where u.id = "invitations"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key = 'admin') and "invitations"."used_at" is null);--> statement-breakpoint
CREATE POLICY "tenants_select_operator" ON "tenants" AS PERMISSIVE FOR SELECT TO "operator_service" USING (true);--> statement-breakpoint
CREATE POLICY "tenants_insert_operator" ON "tenants" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "tenants_update_operator" ON "tenants" AS PERMISSIVE FOR UPDATE TO "operator_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "users_select_operator" ON "users" AS PERMISSIVE FOR SELECT TO "operator_service" USING ("users"."tenant_id" = app_current_tenant_id() and "users"."role_key" = 'admin');--> statement-breakpoint
CREATE POLICY "users_insert_operator" ON "users" AS PERMISSIVE FOR INSERT TO "operator_service" WITH CHECK ("users"."tenant_id" = app_current_tenant_id() and "users"."role_key" = 'admin');--> statement-breakpoint
CREATE POLICY "operator_passkeys_auth_service" ON "operator_passkeys" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "operator_sessions_auth_service" ON "operator_sessions" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "operators_auth_service" ON "operators" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "operators_select_self" ON "operators" AS PERMISSIVE FOR SELECT TO "operator_service" USING (id = app_current_user_id());