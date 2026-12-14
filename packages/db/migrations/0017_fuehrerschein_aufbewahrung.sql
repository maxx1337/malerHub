CREATE POLICY "license_checks_delete_job" ON "license_checks" AS PERMISSIVE FOR DELETE TO "job_service" USING ("license_checks"."tenant_id" = app_current_tenant_id() and "license_checks"."status" = 'approved');
--> statement-breakpoint
GRANT DELETE ON "license_checks" TO job_service;
