-- Push-Abos: RLS auch für den Owner erzwingen; App darf nur eigene lesen, anlegen, löschen (kein UPDATE).
ALTER TABLE "push_subscriptions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "push_subscriptions" TO app_user;
