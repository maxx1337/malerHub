-- Anmelde-Tabellen: tenant_id immer aus users ableiten (nie vom Aufrufer übernehmen).
-- Läuft mit den Rechten des Aufrufers (kein SECURITY DEFINER).
CREATE OR REPLACE FUNCTION app_set_tenant_from_user() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  SELECT u.tenant_id INTO NEW.tenant_id FROM users u WHERE u.id = NEW.user_id;
  IF NEW.tenant_id IS NULL THEN
    RAISE EXCEPTION 'Benutzer für Anmeldedaten nicht gefunden';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER sessions_set_tenant BEFORE INSERT OR UPDATE OF user_id, tenant_id ON "sessions"
  FOR EACH ROW EXECUTE FUNCTION app_set_tenant_from_user();
--> statement-breakpoint
CREATE TRIGGER accounts_set_tenant BEFORE INSERT OR UPDATE OF user_id, tenant_id ON "accounts"
  FOR EACH ROW EXECUTE FUNCTION app_set_tenant_from_user();
--> statement-breakpoint
CREATE TRIGGER passkeys_set_tenant BEFORE INSERT OR UPDATE OF user_id, tenant_id ON "passkeys"
  FOR EACH ROW EXECUTE FUNCTION app_set_tenant_from_user();
--> statement-breakpoint
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "accounts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "verifications" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "passkeys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "invitations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_set_tenant_from_user() TO auth_service;
--> statement-breakpoint
-- Anmeldeschicht (auth_service): eigene Tabellen voll, users/tenants nur das Nötigste.
GRANT SELECT ("id", "tenant_id", "role_key", "display_name", "email", "email_verified", "status", "created_at", "updated_at") ON "users" TO auth_service;
--> statement-breakpoint
GRANT UPDATE ("email_verified", "updated_at") ON "users" TO auth_service;
--> statement-breakpoint
GRANT SELECT ("id", "status") ON "tenants" TO auth_service;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "sessions", "accounts", "verifications", "passkeys" TO auth_service;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "expires_at", "used_at") ON "invitations" TO auth_service;
--> statement-breakpoint
GRANT SELECT ("token_hash"), UPDATE ("used_at") ON "invitations" TO auth_service;
--> statement-breakpoint
-- App (app_user): nur unkritische Spalten lesen, keine Tokens/Schlüssel.
-- Sitzungen: keine Zeitstempel (keine Auswertung, wer wann angemeldet war).
GRANT SELECT ("id", "tenant_id", "user_id"), DELETE ON "sessions" TO app_user;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "provider_id", "created_at") ON "accounts" TO app_user;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "name", "device_type", "backed_up", "aaguid", "created_at"), DELETE ON "passkeys" TO app_user;
--> statement-breakpoint
GRANT SELECT ("id", "tenant_id", "user_id", "expires_at", "used_at", "created_by", "created_at"), INSERT, DELETE ON "invitations" TO app_user;
