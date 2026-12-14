CREATE POLICY "accounts_select_managed" ON "accounts" AS PERMISSIVE FOR SELECT TO "app_user" USING ("accounts"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "accounts_delete" ON "accounts" AS PERMISSIVE FOR DELETE TO "app_user" USING ("accounts"."tenant_id" = app_current_tenant_id() and ("accounts"."user_id" = app_current_user_id() or app_current_role() in ('admin') or (app_current_role() in ('office') and exists (
      select 1 from users u where u.id = "accounts"."user_id" and u.tenant_id = app_current_tenant_id() and u.role_key <> 'admin'))));--> statement-breakpoint
GRANT DELETE ON "accounts" TO app_user;
