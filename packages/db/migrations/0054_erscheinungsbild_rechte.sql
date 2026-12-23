-- Erscheinungsbild je Betrieb: RLS auch für den Tabelleneigentümer, minimale Rechte je Rolle.
ALTER TABLE "tenant_branding" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "tenant_branding" TO app_user;--> statement-breakpoint
-- Vor der Anmeldung nur Name und Bilder, keine Kontaktdaten.
GRANT SELECT ("tenant_id", "public_id", "display_name", "short_name", "icon_background", "icon_version", "logo_version", "logo_width", "logo_height") ON "tenant_branding" TO auth_service;--> statement-breakpoint
GRANT SELECT ("tenant_id", "public_id", "icon_version") ON "tenant_branding" TO job_service;
