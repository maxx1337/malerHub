-- Führerscheinkontrolle: RLS auch für den Owner erzwingen, minimale Rechte.
ALTER TABLE "license_check_settings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "license_drivers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "license_checks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "license_check_photos" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- App (app_user). Zeilen begrenzen die Policies (Rolle, eigener Betrieb, eigene Daten).
GRANT SELECT, INSERT, UPDATE ON "license_check_settings" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("required_classes"), DELETE ON "license_drivers" TO app_user;
--> statement-breakpoint
-- Prüfung: nur Ergebnisfelder änderbar (keine Benachrichtigungs-Zeitstempel, kein Besitzer).
GRANT SELECT, INSERT, DELETE ON "license_checks" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("status", "rejection_reason", "checked_on", "reviewer_user_id", "reviewer_name", "license_classes", "license_expires_on", "updated_at") ON "license_checks" TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("discarded_at"), DELETE ON "license_check_photos" TO app_user;
--> statement-breakpoint
-- Job-Dienst (job_service): lesen, Kontrollen anlegen, Benachrichtigungen vermerken, verworfene Fotos löschen,
-- an Personen senden und abgelaufene Push-Abos löschen.
GRANT SELECT ("id", "status", "settings") ON "tenants" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "status", "email") ON "users" TO job_service;
--> statement-breakpoint
GRANT SELECT ON "license_check_settings", "license_drivers" TO job_service;
--> statement-breakpoint
GRANT SELECT, INSERT ON "license_checks" TO job_service;
--> statement-breakpoint
GRANT UPDATE ("notified_at", "first_reminder_at", "second_reminder_at", "escalated_at", "expiry_warned_at", "updated_at") ON "license_checks" TO job_service;
--> statement-breakpoint
GRANT SELECT, DELETE ON "license_check_photos" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "endpoint", "p256dh", "auth"), DELETE ON "push_subscriptions" TO job_service;
--> statement-breakpoint
GRANT UPDATE ("rejected_at") ON "license_checks" TO app_user;
--> statement-breakpoint
GRANT UPDATE ("rejection_notified_at") ON "license_checks" TO job_service;
--> statement-breakpoint
-- Aufräum-Job: abgelaufene Sitzungen und nie benutzte, abgelaufene Einladungen löschen (Policies begrenzen auf „abgelaufen“).
GRANT SELECT ("id", "tenant_id", "expires_at"), DELETE ON "sessions" TO job_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "used_at", "expires_at"), DELETE ON "invitations" TO job_service;
