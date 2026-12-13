CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "passkeys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"aaguid" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "passkeys_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
ALTER TABLE "passkeys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkeys" ADD CONSTRAINT "passkeys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkeys" ADD CONSTRAINT "passkeys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_provider_account_uq" ON "accounts" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "invitations_tenant_user_idx" ON "invitations" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "passkeys_user_idx" ON "passkeys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_tenant_idx" ON "sessions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE POLICY "tenants_select_auth_service" ON "tenants" AS PERMISSIVE FOR SELECT TO "auth_service" USING (true);--> statement-breakpoint
CREATE POLICY "users_select_auth_service" ON "users" AS PERMISSIVE FOR SELECT TO "auth_service" USING (true);--> statement-breakpoint
CREATE POLICY "users_update_auth_service" ON "users" AS PERMISSIVE FOR UPDATE TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "accounts_auth_service" ON "accounts" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "accounts_select_own" ON "accounts" AS PERMISSIVE FOR SELECT TO "app_user" USING ("accounts"."tenant_id" = app_current_tenant_id() and "accounts"."user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "invitations_select" ON "invitations" AS PERMISSIVE FOR SELECT TO "app_user" USING ("invitations"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "invitations_insert" ON "invitations" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("invitations"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin') or (app_current_role() in ('office') and exists (
      select 1 from users u where u.id = "invitations"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key <> 'admin'))) and "invitations"."created_by" = app_current_user_id() and "invitations"."used_at" is null);--> statement-breakpoint
CREATE POLICY "invitations_delete" ON "invitations" AS PERMISSIVE FOR DELETE TO "app_user" USING ("invitations"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin') or (app_current_role() in ('office') and exists (
      select 1 from users u where u.id = "invitations"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key <> 'admin'))));--> statement-breakpoint
CREATE POLICY "invitations_select_auth_service" ON "invitations" AS PERMISSIVE FOR SELECT TO "auth_service" USING (true);--> statement-breakpoint
CREATE POLICY "invitations_update_auth_service" ON "invitations" AS PERMISSIVE FOR UPDATE TO "auth_service" USING ("invitations"."used_at" is null) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "passkeys_auth_service" ON "passkeys" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "passkeys_select" ON "passkeys" AS PERMISSIVE FOR SELECT TO "app_user" USING ("passkeys"."tenant_id" = app_current_tenant_id() and ("passkeys"."user_id" = app_current_user_id() or app_current_role() in ('admin', 'office')));--> statement-breakpoint
CREATE POLICY "passkeys_delete" ON "passkeys" AS PERMISSIVE FOR DELETE TO "app_user" USING ("passkeys"."tenant_id" = app_current_tenant_id() and ("passkeys"."user_id" = app_current_user_id() or app_current_role() in ('admin') or (app_current_role() in ('office') and exists (
      select 1 from users u where u.id = "passkeys"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key <> 'admin'))));--> statement-breakpoint
CREATE POLICY "sessions_auth_service" ON "sessions" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "sessions_select" ON "sessions" AS PERMISSIVE FOR SELECT TO "app_user" USING ("sessions"."tenant_id" = app_current_tenant_id() and ("sessions"."user_id" = app_current_user_id() or app_current_role() in ('admin') or (app_current_role() in ('office') and exists (
      select 1 from users u where u.id = "sessions"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key <> 'admin'))));--> statement-breakpoint
CREATE POLICY "sessions_delete" ON "sessions" AS PERMISSIVE FOR DELETE TO "app_user" USING ("sessions"."tenant_id" = app_current_tenant_id() and ("sessions"."user_id" = app_current_user_id() or app_current_role() in ('admin') or (app_current_role() in ('office') and exists (
      select 1 from users u where u.id = "sessions"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key <> 'admin'))));--> statement-breakpoint
CREATE POLICY "verifications_auth_service" ON "verifications" AS PERMISSIVE FOR ALL TO "auth_service" USING (true) WITH CHECK (true);