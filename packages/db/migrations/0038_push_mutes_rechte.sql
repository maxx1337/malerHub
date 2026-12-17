-- Abgeschaltete Push-Themen: RLS auch für den Owner erzwingen; App liest/setzt/löscht nur eigene, Job-Dienst liest.
ALTER TABLE "push_mutes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "push_mutes" TO app_user;
--> statement-breakpoint
GRANT SELECT ON "push_mutes" TO job_service;
