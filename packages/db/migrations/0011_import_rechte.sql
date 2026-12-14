ALTER TABLE "import_api_keys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "import_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "import_staging_rows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Import-API (import_service): Schlüssel nur finden, Betrieb nur auf „aktiv“ prüfen, Import-Tabellen voll.
GRANT SELECT ("id", "tenant_id", "key_hash", "revoked_at") ON "import_api_keys" TO import_service;
--> statement-breakpoint
GRANT SELECT ("id", "status") ON "tenants" TO import_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "import_runs", "import_staging_rows" TO import_service;
--> statement-breakpoint
-- App (app_user): Schlüssel ohne Hash sehen und widerrufen (Admin), Laufstatus sehen (Admin/Büro).
-- Keine Rechte auf import_staging_rows (Namen von Mitarbeitenden/Kunden).
GRANT SELECT ("id", "tenant_id", "name", "key_prefix", "created_at", "revoked_at"), UPDATE ("revoked_at") ON "import_api_keys" TO app_user;
--> statement-breakpoint
GRANT SELECT ON "import_runs" TO app_user;
