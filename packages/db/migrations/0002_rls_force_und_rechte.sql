-- Referenzdaten: feste Rollen (vor FORCE RLS, damit der Owner sie schreiben kann).
INSERT INTO "roles" ("key", "label", "sort_order") VALUES
  ('admin', 'Administration', 10),
  ('office', 'Büro', 20),
  ('management', 'Geschäftsführung', 30),
  ('worker', 'Baustelle', 40)
ON CONFLICT ("key") DO UPDATE SET "label" = EXCLUDED."label", "sort_order" = EXCLUDED."sort_order";
--> statement-breakpoint
-- RLS auch für den Tabellen-Owner erzwingen (zweite Schutzlinie).
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "roles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_log" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Minimale Rechte für die App-Rolle. RLS-Policies schränken zusätzlich auf Zeilen ein.
GRANT SELECT ON "roles" TO app_user;
--> statement-breakpoint
GRANT SELECT ON "tenants" TO app_user;
--> statement-breakpoint
-- Status, Slug und Einstellungen (Module = Lizenz) pflegt nur der Betreiber.
GRANT UPDATE ("name", "updated_at") ON "tenants" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "users" TO app_user;
--> statement-breakpoint
-- Audit-Log: nur anhängen und lesen, niemals ändern oder löschen.
GRANT SELECT, INSERT ON "audit_log" TO app_user;
--> statement-breakpoint
