-- Erinnerungen: RLS auch für den Owner erzwingen. Die App setzt und ändert nur den Zeitpunkt der eigenen
-- Erinnerung; der Job-Dienst liest fällige und löscht sie nach dem Push.
ALTER TABLE "reminders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("remind_at"), DELETE ON "reminders" TO app_user;
--> statement-breakpoint
GRANT SELECT, DELETE ON "reminders" TO job_service;
