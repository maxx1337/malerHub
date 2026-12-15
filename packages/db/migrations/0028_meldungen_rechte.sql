-- Meldungen: RLS auch für den Owner, minimale Rechte.
ALTER TABLE "reports" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- App: lesen, melden (Policy: nur offen, im eigenen Namen), erledigen. Kein DELETE (löscht nur der Job nach Ablauf der Frist).
GRANT SELECT, INSERT ON "reports" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("status", "done_at", "updated_at") ON "reports" TO app_user;
--> statement-breakpoint
-- Job: Büro benachrichtigen (vermerken), erledigte nach der Frist löschen.
GRANT SELECT, UPDATE ("notified_at"), DELETE ON "reports" TO job_service;
--> statement-breakpoint
-- Job: Push nur an Admin/Büro, dafür die Rolle lesen.
GRANT SELECT ("role_key") ON "users" TO job_service;
