-- Ruhezeiten: RLS auch für den Owner erzwingen. App liest/setzt nur die eigene Einstellung (nie held_at),
-- Job-Dienst liest und vermerkt zurückgehaltene Hinweise (nur held_at).
ALTER TABLE "push_quiet_hours" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("enabled", "start_minute", "end_minute", "weekends", "updated_at") ON "push_quiet_hours" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("held_at") ON "push_quiet_hours" TO job_service;
