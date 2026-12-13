ALTER TABLE "users" DROP CONSTRAINT "users_tenant_email_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "users_tenant_email_lower_uq" ON "users" USING btree ("tenant_id",lower("email"));--> statement-breakpoint
ALTER POLICY "audit_log_select_admin" ON "audit_log" TO app_user USING ("audit_log"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));