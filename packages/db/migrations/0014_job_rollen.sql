-- Hintergrund-Jobs (pg-boss, ADR 0019). Zwei Rollen, beide ohne Login, ohne Superuser, ohne BYPASSRLS:
--  * job_service: fachliche Job-Logik (Erinnerungen, Aufräumen). Arbeitet wie import_service je
--    Betrieb mit gesetztem app.tenant_id und sieht nur, was die Policies `TO job_service` erlauben.
--  * job_queue: besitzt die Queue-Tabellen von pg-boss im eigenen Schema `pgboss`, keine Rechte auf
--    App-Tabellen. pg-boss verbindet sich mit `-c role=job_queue`.
-- Clusterweit, daher idempotent.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'job_service') THEN
    CREATE ROLE job_service NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'job_queue') THEN
    CREATE ROLE job_queue NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO job_service;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO job_service;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS pgboss;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA pgboss TO job_queue;
