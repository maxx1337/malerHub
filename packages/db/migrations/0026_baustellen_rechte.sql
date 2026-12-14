-- Kunden und Baustellen aus WinWorker (ADR 0024): RLS auch für den Owner, minimale Rechte.
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sites" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- App: nur lesen (Zeilen begrenzen die Policies: Büro alles, Baustelle nur aktive Baustellen, keine Kunden).
GRANT SELECT ON "customers", "sites" TO app_user;
--> statement-breakpoint
-- Übernahme-Job: vollständige Läufe und deren Staging-Zeilen lesen, Übernahme vermerken.
GRANT SELECT ("id", "tenant_id", "entity", "status", "row_count", "completed_at", "applied_at") ON "import_runs" TO job_service;
--> statement-breakpoint
GRANT UPDATE ("applied_at") ON "import_runs" TO job_service;
--> statement-breakpoint
GRANT SELECT ON "import_staging_rows" TO job_service;
--> statement-breakpoint
-- Kein DELETE: Was in WinWorker fehlt, wird inaktiv gesetzt.
GRANT SELECT, INSERT, UPDATE ("name", "active", "updated_at") ON "customers" TO job_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("number", "name", "street", "postal_code", "city", "customer_external_id", "active", "start_date", "end_date", "updated_at") ON "sites" TO job_service;
