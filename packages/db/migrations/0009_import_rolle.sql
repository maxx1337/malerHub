-- Rolle der Import-API (WinWorker-Sync, ADR 0015): findet den API-Schlüssel ohne
-- Mandanten-Kontext und arbeitet danach nur im Mandanten des Schlüssels auf Import-Tabellen.
-- Kein Superuser, kein BYPASSRLS. Clusterweit, daher idempotent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'import_service') THEN
    CREATE ROLE import_service NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO import_service;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO import_service;
