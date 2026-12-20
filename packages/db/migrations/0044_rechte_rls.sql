-- Konfigurierbare Rechte (ADR 0031): RLS auch für den Owner, Rechte für die App, Prüffunktionen.
ALTER TABLE "role_permissions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "user_permissions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "role_permissions" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "user_permissions" TO app_user;
--> statement-breakpoint
-- Hat die handelnde Person das Recht zusätzlich freigeschaltet bekommen (für ihre Rolle oder für
-- sie selbst)? Nur für Geschäftsführung und Baustelle; Admin und Büro prüfen die Policies über
-- roleIn(...). Liest unter RLS (SECURITY INVOKER), Abhängigkeiten wie GRANT_IMPLIES im Schema.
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
    )
  $$;
--> statement-breakpoint
-- Alle freigeschalteten Rechte der handelnden Person (für die App-Prüfung, einmal pro Anfrage).
CREATE OR REPLACE FUNCTION app_permission_grants() RETURNS text[]
  LANGUAGE sql STABLE
  AS $$
    SELECT coalesce(array_agg(p ORDER BY p), '{}')
    FROM unnest(ARRAY['reports.view', 'reports.manage', 'announcements.manage',
                      'license.view', 'license.manage', 'license.review']) AS p
    WHERE app_has_grant(p)
  $$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_has_grant(text), app_permission_grants() TO app_user;
