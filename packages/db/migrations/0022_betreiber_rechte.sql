-- Betreiber-Oberfläche (ADR 0021): RLS auch für den Owner erzwingen, minimale Spaltenrechte.
ALTER TABLE "operators" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "operator_sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "operator_passkeys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Anmeldeschicht (auth_service): Betreiber finden, Einladung einlösen, Sitzungen und Passkeys verwalten.
-- Betreiber anlegen/löschen nur per Kommandozeile (Owner).
GRANT SELECT ("id", "display_name", "email", "email_verified", "status", "invite_token_hash", "invite_expires_at", "created_at", "updated_at") ON "operators" TO auth_service;
--> statement-breakpoint
GRANT UPDATE ("email_verified", "invite_token_hash", "invite_expires_at", "updated_at") ON "operators" TO auth_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "operator_sessions", "operator_passkeys" TO auth_service;
--> statement-breakpoint
-- Betreiber-Oberfläche (operator_service): Stammdaten-Ebene, keine Fachdaten, keine Secrets/Hashes lesen.
-- INSERT auf ganze Tabellen (Drizzle schreibt DEFAULT ausdrücklich); welche Zeilen, begrenzen die Policies.
GRANT SELECT ("id", "display_name", "status") ON "operators" TO operator_service;
--> statement-breakpoint
GRANT SELECT ("id", "slug", "name", "status", "settings", "created_at"), INSERT, UPDATE ("name", "status", "settings", "updated_at") ON "tenants" TO operator_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "name", "key_prefix", "created_at", "revoked_at"), INSERT, UPDATE ("revoked_at") ON "import_api_keys" TO operator_service;
--> statement-breakpoint
GRANT SELECT ("tenant_id", "directory_id", "client_id", "enabled", "updated_at"), INSERT, UPDATE ("directory_id", "client_id", "client_secret_enc", "enabled", "updated_at") ON "entra_configs" TO operator_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "role_key", "display_name", "email", "status", "created_at"), INSERT ON "users" TO operator_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "expires_at", "used_at", "created_at"), INSERT, DELETE ON "invitations" TO operator_service;
--> statement-breakpoint
GRANT INSERT ON "audit_log" TO operator_service;
