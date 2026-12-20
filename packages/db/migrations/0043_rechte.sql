CREATE TABLE "role_permissions" (
	"tenant_id" uuid NOT NULL,
	"role_key" text NOT NULL,
	"permission" text NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_permissions_tenant_id_role_key_permission_pk" PRIMARY KEY("tenant_id","role_key","permission"),
	CONSTRAINT "role_permissions_permission_ck" CHECK ("role_permissions"."permission" in ('reports.view', 'reports.manage', 'announcements.manage', 'license.view', 'license.manage', 'license.review')),
	CONSTRAINT "role_permissions_role_ck" CHECK ("role_permissions"."role_key" in ('management', 'worker'))
);
--> statement-breakpoint
ALTER TABLE "role_permissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_permissions" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"permission" text NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_permissions_user_id_permission_pk" PRIMARY KEY("user_id","permission"),
	CONSTRAINT "user_permissions_permission_ck" CHECK ("user_permissions"."permission" in ('reports.view', 'reports.manage', 'announcements.manage', 'license.view', 'license.manage', 'license.review'))
);
--> statement-breakpoint
ALTER TABLE "user_permissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_permissions_tenant_idx" ON "user_permissions" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "role_permissions_select" ON "role_permissions" AS PERMISSIVE FOR SELECT TO "app_user" USING ("role_permissions"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "role_permissions_insert_admin" ON "role_permissions" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("role_permissions"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));--> statement-breakpoint
CREATE POLICY "role_permissions_delete_admin" ON "role_permissions" AS PERMISSIVE FOR DELETE TO "app_user" USING ("role_permissions"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));--> statement-breakpoint
CREATE POLICY "user_permissions_select" ON "user_permissions" AS PERMISSIVE FOR SELECT TO "app_user" USING ("user_permissions"."tenant_id" = app_current_tenant_id() and ("user_permissions"."user_id" = app_current_user_id() or app_current_role() in ('admin')));--> statement-breakpoint
CREATE POLICY "user_permissions_insert_admin" ON "user_permissions" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("user_permissions"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin') and exists (select 1 from users u where u.id = "user_permissions"."user_id" and u.tenant_id = app_current_tenant_id()));--> statement-breakpoint
CREATE POLICY "user_permissions_delete_admin" ON "user_permissions" AS PERMISSIVE FOR DELETE TO "app_user" USING ("user_permissions"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));