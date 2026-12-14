-- Betreiber-Oberfläche (ADR 0021): Rolle ohne Login, ohne Superuser, ohne BYPASSRLS.
-- Sieht nur, was Policies `TO operator_service` erlauben (Stammdaten-Ebene, keine Fachdaten).
-- Clusterweit, daher idempotent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'operator_service') THEN
    CREATE ROLE operator_service NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO operator_service;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_current_tenant_id(), app_current_user_id() TO operator_service;
