-- Rolle der Anmeldeschicht (Better Auth, ADR 0013): arbeitet vor der Anmeldung ohne
-- Mandanten-Kontext, darf aber nur Anmelde-Tabellen und wenige Spalten von users/tenants.
-- Kein Superuser, kein BYPASSRLS. Clusterweit, daher idempotent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'auth_service') THEN
    CREATE ROLE auth_service NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO auth_service;
