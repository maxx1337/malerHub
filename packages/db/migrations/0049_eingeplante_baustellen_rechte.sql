-- Einteilung, Ansprechpartner, Leistungen, Material, Mitarbeitende und deren Zuordnung (ADR 0032):
-- RLS auch für den Owner erzwingen, minimale Rechte.
ALTER TABLE "employees" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "employee_links" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "site_assignments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "site_contacts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "site_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "site_materials" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- App: Schnappschüsse nur lesen (Zeilen begrenzen die Policies). Zuordnung: Admin und Büro setzen und lösen sie.
GRANT SELECT ON "employees", "site_assignments", "site_contacts", "site_items", "site_materials" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("employee_external_id"), DELETE ON "employee_links" TO app_user;
--> statement-breakpoint
-- Übernahme-Job: ersetzt den Schnappschuss (neu und geändert schreiben, Fehlendes löschen).
GRANT SELECT, INSERT, UPDATE ("personnel_number", "first_name", "last_name", "active", "updated_at"), DELETE ON "employees" TO job_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("site_external_id", "employee_external_id", "start_date", "end_date", "updated_at"), DELETE ON "site_assignments" TO job_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("site_external_id", "name", "phone", "updated_at"), DELETE ON "site_contacts" TO job_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("site_external_id", "position", "title", "short_text", "quantity", "unit", "sort_order", "updated_at"), DELETE ON "site_items" TO job_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("site_external_id", "material_external_id", "name", "quantity", "unit", "updated_at"), DELETE ON "site_materials" TO job_service;
