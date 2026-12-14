# Changelog

## Unveröffentlicht

- Betrieb: Docker Compose für Produktion (Caddy mit HTTPS/HSTS, App, Postgres 17), Datenbank-Rollen (`app_owner`, `app_login`), pgBackRest (WAL-Archiv, PITR) und täglicher verschlüsselter `pg_dump` nach Hetzner Object Storage, monatlicher automatischer Restore-Test mit Bericht, Deploy-Skript, systemd-Timer, Smoke-Test in CI. Für Büro/Baustelle ändert sich nichts.

- Fundament: Monorepo, PGlite-Dev-Setup, Basisschema (tenants, users, roles, audit_log) mit RLS und `withTenant`, Seed, Biome, Vitest, Playwright-Smoke-Test, CI.
