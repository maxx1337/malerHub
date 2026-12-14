CREATE TABLE "import_api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key_prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "import_api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
ALTER TABLE "import_api_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"chunks_total" integer NOT NULL,
	"received_chunks" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"row_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'receiving' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "import_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "import_staging_rows" (
	"tenant_id" uuid NOT NULL,
	"import_run_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "import_staging_rows_import_run_id_external_id_pk" PRIMARY KEY("import_run_id","external_id")
);
--> statement-breakpoint
ALTER TABLE "import_staging_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_api_keys" ADD CONSTRAINT "import_api_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_staging_rows" ADD CONSTRAINT "import_staging_rows_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_staging_rows" ADD CONSTRAINT "import_staging_rows_import_run_id_import_runs_id_fk" FOREIGN KEY ("import_run_id") REFERENCES "public"."import_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_api_keys_tenant_idx" ON "import_api_keys" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "import_runs_tenant_run_entity_idx" ON "import_runs" USING btree ("tenant_id","run_id","entity");--> statement-breakpoint
CREATE INDEX "import_runs_tenant_entity_status_idx" ON "import_runs" USING btree ("tenant_id","entity","status");--> statement-breakpoint
CREATE INDEX "import_staging_rows_tenant_idx" ON "import_staging_rows" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "tenants_select_import_service" ON "tenants" AS PERMISSIVE FOR SELECT TO "import_service" USING ("tenants"."id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "import_api_keys_select_admin" ON "import_api_keys" AS PERMISSIVE FOR SELECT TO "app_user" USING ("import_api_keys"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin'));--> statement-breakpoint
CREATE POLICY "import_api_keys_update_admin" ON "import_api_keys" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("import_api_keys"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin') and "import_api_keys"."revoked_at" is null) WITH CHECK ("import_api_keys"."tenant_id" = app_current_tenant_id() and "import_api_keys"."revoked_at" is not null);--> statement-breakpoint
CREATE POLICY "import_api_keys_select_import_service" ON "import_api_keys" AS PERMISSIVE FOR SELECT TO "import_service" USING ("import_api_keys"."revoked_at" is null and (app_current_tenant_id() is null or "import_api_keys"."tenant_id" = app_current_tenant_id()));--> statement-breakpoint
CREATE POLICY "import_runs_select_office" ON "import_runs" AS PERMISSIVE FOR SELECT TO "app_user" USING ("import_runs"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "import_runs_all_import_service" ON "import_runs" AS PERMISSIVE FOR ALL TO "import_service" USING ("import_runs"."tenant_id" = app_current_tenant_id()) WITH CHECK ("import_runs"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "import_staging_rows_all_import_service" ON "import_staging_rows" AS PERMISSIVE FOR ALL TO "import_service" USING ("import_staging_rows"."tenant_id" = app_current_tenant_id()) WITH CHECK ("import_staging_rows"."tenant_id" = app_current_tenant_id());