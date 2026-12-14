# Changelog

## Unveröffentlicht

- Betrieb: Docker Compose für Produktion (Caddy mit HTTPS/HSTS, App, Postgres 17), Datenbank-Rollen (`app_owner`, `app_login`), pgBackRest (WAL-Archiv, PITR) und täglicher verschlüsselter `pg_dump` nach Hetzner Object Storage, monatlicher automatischer Restore-Test mit Bericht, Deploy-Skript, systemd-Timer, Smoke-Test in CI. Für Büro/Baustelle ändert sich nichts.
- PWA (Strang 3): Manifest und Icons, Service Worker mit Offline-Seite (cacht nur statische Dateien), Upload-Outbox in IndexedDB (Dexie) mit Wiederholung und Idempotency-Key, Kamera-Komponente ohne Galerie und ohne EXIF, Web Push (VAPID, Erlaubnis nur nach Tipp, iPhone-Hinweis, Testnachricht), Seite „Dieses Handy“, Abmelden räumt Push-Abo und wartende Fotos auf. Neue Tabelle `push_subscriptions` (RLS: nur eigene). Neue Env (optional): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.

- Import-API für den WinWorker-Sync (`POST /api/import/winworker/v1`): API-Schlüssel pro Betrieb (nur Hash, Betreiber-Skript `pnpm db:import-key`), Rolle `import_service` mit RLS, Staging-Tabellen mit Schnappschuss-Regeln (idempotent, `held` bei starker Schrumpfung, Aufbewahrung nur neuester Stand), Rate Limit, Body-Limit.
- Microsoft-Anmeldung (Entra) optional pro Betrieb: Tabelle `entra_configs` (Secret verschlüsselt), Button auf `/anmelden` (`?betrieb=<kürzel>`), Zuordnung nur zu bestehenden Personen (höchstens ein Microsoft-Konto per E-Mail), „Zugang zurücksetzen“ löst auch die Microsoft-Verknüpfung, Betreiber-Skript `pnpm auth:entra`. Neue Env: `DATA_ENCRYPTION_KEY`.
- Anmeldung (Strang 2): Better Auth mit Passkey, Einladungslink (24 h, einmalig, QR-Code/WhatsApp), Team-Seite (Person anlegen, einladen, Zugang zurücksetzen), Rolle `auth_service` mit RLS, zentrale `authorize()`, Session → `TenantContext`, Betreiber-Skript `pnpm auth:invite`. Neue Env: `APP_URL`, `BETTER_AUTH_SECRET`.
- WinWorker-Sync-Dienst (`packages/sync-winworker`): Read-only-Zugriff (mssql) mit vierfachem Schreibschutz, Mapping, Mock-Daten, Push an Import-API mit Wiederholung; Import-Vertrag v1 in `@malerhub/shared`. WinWorker-Abfragen noch Platzhalter (Termin 16.12.2026).
- Fundament: Monorepo, PGlite-Dev-Setup, Basisschema (tenants, users, roles, audit_log) mit RLS und `withTenant`, Seed, Biome, Vitest, Playwright-Smoke-Test, CI.
