-- Gelesen-Zeitpunkte: RLS auch für den Owner erzwingen; App liest/setzt nur eigene, Job-Dienst liest.
ALTER TABLE "inbox_reads" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("seen_at") ON "inbox_reads" TO app_user;
--> statement-breakpoint
GRANT SELECT ON "inbox_reads" TO job_service;
