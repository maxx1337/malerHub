# Changelog

## Unveröffentlicht

- Betrieb: Docker Compose für Produktion (Caddy mit HTTPS/HSTS, App, Postgres 17), Datenbank-Rollen (`app_owner`, `app_login`), pgBackRest (WAL-Archiv, PITR) und täglicher verschlüsselter `pg_dump` nach Hetzner Object Storage, monatlicher automatischer Restore-Test mit Bericht, Deploy-Skript, systemd-Timer, Smoke-Test in CI. Für Büro/Baustelle ändert sich nichts.
- Anmeldung (Strang 2): Better Auth mit Passkey, Einladungslink (24 h, einmalig, QR-Code/WhatsApp), Team-Seite (Person anlegen, einladen, Zugang zurücksetzen), Rolle `auth_service` mit RLS, zentrale `authorize()`, Session → `TenantContext`, Betreiber-Skript `pnpm auth:invite`. Neue Env: `APP_URL`, `BETTER_AUTH_SECRET`.
- WinWorker-Sync-Dienst (`packages/sync-winworker`): Read-only-Zugriff (mssql) mit vierfachem Schreibschutz, Mapping, Mock-Daten, Push an Import-API mit Wiederholung; Import-Vertrag v1 in `@malerhub/shared`. WinWorker-Abfragen noch Platzhalter (Termin 16.12.2026).
- Fundament: Monorepo, PGlite-Dev-Setup, Basisschema (tenants, users, roles, audit_log) mit RLS und `withTenant`, Seed, Biome, Vitest, Playwright-Smoke-Test, CI.
