-- Sicherheitsunterweisung (ADR 0035): RLS auch für den Tabelleneigentümer, minimale Rechte je Rolle.
ALTER TABLE "training_topics" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "training_packages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "training_versions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "training_assignments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "training_talks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "training_records" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "training_questions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "training_topics" TO app_user;
--> statement-breakpoint
-- Pakete löscht nur der Job (erst Dateien, dann Zeile).
GRANT SELECT, INSERT ON "training_packages" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("status", "title", "launch_path", "file_count") ON "training_packages" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "training_versions" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "training_assignments" TO app_user;
--> statement-breakpoint
-- notified_for und reminded_for bleiben dem Job vorbehalten.
GRANT UPDATE ("interval_months", "due_on", "due_set_at") ON "training_assignments" TO app_user;
--> statement-breakpoint
-- Gespräche: nie ändern, nur bestätigen oder (ohne Nachweis) zurücknehmen.
GRANT SELECT, INSERT, DELETE ON "training_talks" TO app_user;
--> statement-breakpoint
-- Nachweise: Person, Thema, Inhalt und „bestanden am“ sind unveränderlich, Löschen nur durch den Job.
GRANT SELECT, INSERT ON "training_records" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("talk_id", "signed_at", "signature_kind", "signature_png", "paper_filed_on", "cancelled_at") ON "training_records" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON "training_questions" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("answer", "resolved_at") ON "training_questions" TO app_user;
--> statement-breakpoint
-- Job-Dienst: nur Spalten für Fälligkeit, Erinnerung und Löschfristen, keine Inhalte und keine Unterschriften.
GRANT SELECT ("id", "tenant_id", "interval_months", "archived_at") ON "training_topics" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "status", "created_at"), DELETE ON "training_packages" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "topic_id", "published_at") ON "training_versions" TO job_service;
--> statement-breakpoint
GRANT SELECT, UPDATE ("notified_for", "reminded_for") ON "training_assignments" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "topic_id", "held_on"), DELETE ON "training_talks" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "topic_id", "passed_at", "talk_id", "signed_at", "cancelled_at"), DELETE ON "training_records" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "resolved_at", "answer_notified_at"), UPDATE ("answer_notified_at"), DELETE ON "training_questions" TO job_service;
--> statement-breakpoint
-- Eingeschlossene Rechte wie GRANT_IMPLIES im Schema (ersetzt die Fassung aus 0044).
CREATE OR REPLACE FUNCTION app_has_grant(p text) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT app_current_role() IN ('management', 'worker') AND EXISTS (
      SELECT 1 FROM (
        SELECT permission FROM role_permissions
          WHERE tenant_id = app_current_tenant_id() AND role_key = app_current_role()
        UNION ALL
        SELECT permission FROM user_permissions
          WHERE tenant_id = app_current_tenant_id() AND user_id = app_current_user_id()
      ) g
      WHERE g.permission = p
         OR (p = 'reports.view' AND g.permission = 'reports.manage')
         OR (p = 'license.view' AND g.permission IN ('license.manage', 'license.review'))
         OR (p = 'training.view' AND g.permission IN ('training.manage', 'training.instruct'))
    )
  $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_permission_grants() RETURNS text[]
  LANGUAGE sql STABLE
  AS $$
    SELECT coalesce(array_agg(p ORDER BY p), '{}')
    FROM unnest(ARRAY['reports.view', 'reports.manage', 'announcements.manage',
                      'license.view', 'license.manage', 'license.review',
                      'training.view', 'training.manage', 'training.instruct']) AS p
    WHERE app_has_grant(p)
  $$;
