ALTER TABLE "entra_configs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Anmeldeschicht: Konfiguration lesen (inkl. verschlüsseltem Secret), Betrieb per Kürzel finden.
GRANT SELECT ON "entra_configs" TO auth_service;
--> statement-breakpoint
GRANT SELECT ("slug") ON "tenants" TO auth_service;
--> statement-breakpoint
-- App: nur Admin sieht, ob Entra eingerichtet ist – nie das Secret.
GRANT SELECT ("tenant_id", "directory_id", "client_id", "enabled", "updated_at") ON "entra_configs" TO app_user;
