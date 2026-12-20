CREATE TABLE "employee_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"employee_external_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employee_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"personnel_number" text,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "site_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"site_external_id" text NOT NULL,
	"employee_external_id" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "site_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"site_external_id" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_contacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "site_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"site_external_id" text NOT NULL,
	"position" text NOT NULL,
	"title" text,
	"short_text" text NOT NULL,
	"quantity" numeric(14, 3),
	"unit" text,
	"sort_order" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "site_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"site_external_id" text NOT NULL,
	"material_external_id" text,
	"name" text NOT NULL,
	"quantity" numeric(14, 3),
	"unit" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_materials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "employee_links" ADD CONSTRAINT "employee_links_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_links" ADD CONSTRAINT "employee_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_assignments" ADD CONSTRAINT "site_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_contacts" ADD CONSTRAINT "site_contacts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_items" ADD CONSTRAINT "site_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_materials" ADD CONSTRAINT "site_materials_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employee_links_user_uq" ON "employee_links" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employee_links_tenant_employee_uq" ON "employee_links" USING btree ("tenant_id","employee_external_id");--> statement-breakpoint
CREATE INDEX "employee_links_tenant_idx" ON "employee_links" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_tenant_external_idx" ON "employees" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_assignments_tenant_external_idx" ON "site_assignments" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE INDEX "site_assignments_employee_idx" ON "site_assignments" USING btree ("tenant_id","employee_external_id","start_date");--> statement-breakpoint
CREATE INDEX "site_assignments_site_idx" ON "site_assignments" USING btree ("tenant_id","site_external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_contacts_tenant_external_idx" ON "site_contacts" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE INDEX "site_contacts_site_idx" ON "site_contacts" USING btree ("tenant_id","site_external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_items_tenant_external_idx" ON "site_items" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE INDEX "site_items_site_idx" ON "site_items" USING btree ("tenant_id","site_external_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "site_materials_tenant_external_idx" ON "site_materials" USING btree ("tenant_id","external_id");--> statement-breakpoint
CREATE INDEX "site_materials_site_idx" ON "site_materials" USING btree ("tenant_id","site_external_id");--> statement-breakpoint
CREATE POLICY "employee_links_select" ON "employee_links" AS PERMISSIVE FOR SELECT TO "app_user" USING ("employee_links"."tenant_id" = app_current_tenant_id() and (app_current_role() in ('admin', 'office') or "employee_links"."user_id" = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "employee_links_insert" ON "employee_links" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ("employee_links"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office') and exists (select 1 from users u where u.id = "employee_links"."user_id" and u.tenant_id = "employee_links"."tenant_id"));--> statement-breakpoint
CREATE POLICY "employee_links_update" ON "employee_links" AS PERMISSIVE FOR UPDATE TO "app_user" USING ("employee_links"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office')) WITH CHECK ("employee_links"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office') and exists (select 1 from users u where u.id = "employee_links"."user_id" and u.tenant_id = "employee_links"."tenant_id"));--> statement-breakpoint
CREATE POLICY "employee_links_delete" ON "employee_links" AS PERMISSIVE FOR DELETE TO "app_user" USING ("employee_links"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "employees_select_office" ON "employees" AS PERMISSIVE FOR SELECT TO "app_user" USING ("employees"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office'));--> statement-breakpoint
CREATE POLICY "employees_select_job" ON "employees" AS PERMISSIVE FOR SELECT TO "job_service" USING ("employees"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "employees_insert_job" ON "employees" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("employees"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "employees_update_job" ON "employees" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("employees"."tenant_id" = app_current_tenant_id()) WITH CHECK ("employees"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "employees_delete_job" ON "employees" AS PERMISSIVE FOR DELETE TO "job_service" USING ("employees"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_assignments_select_office" ON "site_assignments" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_assignments"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "site_assignments_select_worker" ON "site_assignments" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_assignments"."tenant_id" = app_current_tenant_id() and app_current_role() in ('worker') and "site_assignments"."employee_external_id" = (
        select l.employee_external_id from employee_links l
        where l.tenant_id = app_current_tenant_id() and l.user_id = app_current_user_id()));--> statement-breakpoint
CREATE POLICY "site_assignments_select_job" ON "site_assignments" AS PERMISSIVE FOR SELECT TO "job_service" USING ("site_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_assignments_insert_job" ON "site_assignments" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("site_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_assignments_update_job" ON "site_assignments" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("site_assignments"."tenant_id" = app_current_tenant_id()) WITH CHECK ("site_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_assignments_delete_job" ON "site_assignments" AS PERMISSIVE FOR DELETE TO "job_service" USING ("site_assignments"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_contacts_select_office" ON "site_contacts" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_contacts"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "site_contacts_select_worker" ON "site_contacts" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_contacts"."tenant_id" = app_current_tenant_id() and app_current_role() in ('worker') and exists (
        select 1 from site_assignments a
        where a.tenant_id = "site_contacts"."tenant_id" and a.site_external_id = "site_contacts"."site_external_id"
          and a.start_date <= (now() at time zone 'Europe/Berlin')::date + 7 and a.end_date >= (now() at time zone 'Europe/Berlin')::date));--> statement-breakpoint
CREATE POLICY "site_contacts_select_job" ON "site_contacts" AS PERMISSIVE FOR SELECT TO "job_service" USING ("site_contacts"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_contacts_insert_job" ON "site_contacts" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("site_contacts"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_contacts_update_job" ON "site_contacts" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("site_contacts"."tenant_id" = app_current_tenant_id()) WITH CHECK ("site_contacts"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_contacts_delete_job" ON "site_contacts" AS PERMISSIVE FOR DELETE TO "job_service" USING ("site_contacts"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_items_select_office" ON "site_items" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_items"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "site_items_select_worker" ON "site_items" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_items"."tenant_id" = app_current_tenant_id() and app_current_role() in ('worker') and exists (select 1 from sites s where s.tenant_id = "site_items"."tenant_id" and s.external_id = "site_items"."site_external_id"));--> statement-breakpoint
CREATE POLICY "site_items_select_job" ON "site_items" AS PERMISSIVE FOR SELECT TO "job_service" USING ("site_items"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_items_insert_job" ON "site_items" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("site_items"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_items_update_job" ON "site_items" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("site_items"."tenant_id" = app_current_tenant_id()) WITH CHECK ("site_items"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_items_delete_job" ON "site_items" AS PERMISSIVE FOR DELETE TO "job_service" USING ("site_items"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_materials_select_office" ON "site_materials" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_materials"."tenant_id" = app_current_tenant_id() and app_current_role() in ('admin', 'office', 'management'));--> statement-breakpoint
CREATE POLICY "site_materials_select_worker" ON "site_materials" AS PERMISSIVE FOR SELECT TO "app_user" USING ("site_materials"."tenant_id" = app_current_tenant_id() and app_current_role() in ('worker') and exists (select 1 from sites s where s.tenant_id = "site_materials"."tenant_id" and s.external_id = "site_materials"."site_external_id"));--> statement-breakpoint
CREATE POLICY "site_materials_select_job" ON "site_materials" AS PERMISSIVE FOR SELECT TO "job_service" USING ("site_materials"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_materials_insert_job" ON "site_materials" AS PERMISSIVE FOR INSERT TO "job_service" WITH CHECK ("site_materials"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_materials_update_job" ON "site_materials" AS PERMISSIVE FOR UPDATE TO "job_service" USING ("site_materials"."tenant_id" = app_current_tenant_id()) WITH CHECK ("site_materials"."tenant_id" = app_current_tenant_id());--> statement-breakpoint
CREATE POLICY "site_materials_delete_job" ON "site_materials" AS PERMISSIVE FOR DELETE TO "job_service" USING ("site_materials"."tenant_id" = app_current_tenant_id());