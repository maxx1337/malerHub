-- Aushänge: RLS auch für den Owner, minimale Rechte.
ALTER TABLE "announcements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- App: alle lesen; Admin/Büro (Policy) anlegen, ändern, löschen. notified_at setzt nur der Job
-- (beim Anlegen per Policy leer, danach ohne UPDATE-Recht).
GRANT SELECT, INSERT, DELETE ON "announcements" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("title", "body", "pinned", "expires_on", "updated_at") ON "announcements" TO app_user;
--> statement-breakpoint
-- Job: alle per Push informieren (vermerken), abgelaufene löschen.
GRANT SELECT, UPDATE ("notified_at"), DELETE ON "announcements" TO job_service;
