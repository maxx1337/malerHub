-- Eigene Adressen pro Betrieb (ADR 0022): RLS auch für den Owner, minimale Spaltenrechte.
ALTER TABLE "tenant_domains" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Anmeldeschicht/TLS-Freigabe: Host → Betrieb (nur bestätigte nutzt sie).
GRANT SELECT ("tenant_id", "hostname", "verified_at") ON "tenant_domains" TO auth_service;
--> statement-breakpoint
-- App und Jobs: eigene Adresse für Links.
GRANT SELECT ("tenant_id", "hostname", "verified_at") ON "tenant_domains" TO app_user, job_service;
--> statement-breakpoint
-- Betreiber-Oberfläche: eintragen, bestätigen, entfernen.
GRANT SELECT, INSERT, UPDATE ("hostname", "verification_token", "verified_at"), DELETE ON "tenant_domains" TO operator_service;
