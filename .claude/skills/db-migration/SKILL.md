---
name: db-migration
description: Datenbankschema in MalerHub ändern – Drizzle-Schema anpassen, Migration erzeugen, RLS-Policies und Grants ergänzen, RLS-Tests schreiben, auf PGlite und echtem Postgres prüfen. Nutzen bei jeder Änderung in packages/db/src/schema oder packages/db/migrations.
---

# DB-Migration

## Vorher

- Datenverlust möglich (Spalte/Tabelle löschen, Typ ändern, Daten umschreiben)? **Erst den Menschen fragen.**
- Neue personenbezogene Felder? **Erst fragen** (docs/privacy.md, Datensparsamkeit).
- Änderung an RLS-Grundprinzipien (`withTenant`, `app_*`-Funktionen, Rolle `app_user`)? **Erst fragen**, neuer ADR.

## Schritte

1. Schema in `packages/db/src/schema/<tabelle>.ts` ändern. Neue Tabelle:
   - `tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" })` + Index.
   - `pgPolicy(...)` für jede erlaubte Operation, `to: appUser`, Bausteine aus `./_rls` (`currentTenantId`, `currentUserId`, `roleIn`).
   - `withCheck` bei insert/update immer mit `tenant_id = currentTenantId`.
   - `.enableRLS()` am Ende; in `schema/index.ts` exportieren.
2. `pnpm db:generate` → neue Datei in `packages/db/migrations`. SQL lesen!
3. Custom-Migration für das, was drizzle-kit nicht kann: `pnpm --filter @malerhub/db exec drizzle-kit generate --custom --name=<name>`
   - `ALTER TABLE "<t>" FORCE ROW LEVEL SECURITY;`
   - minimale `GRANT … ON "<t>" TO app_user;` (Protokolle: nur SELECT, INSERT)
   - Statements mit `--> statement-breakpoint` trennen.
4. Tests in `packages/db/test/<tabelle>.rls.test.ts` (Pflichtfälle: docs/testing.md):
   Mandant A ≠ B (lesen/ändern/löschen/einfügen), Worker nur Eigenes, Rollenrechte.
5. Seed (`packages/db/src/seed.ts`) ergänzen, falls Tests/E2E Daten brauchen (nur erfundene Daten, beide Mandanten).
6. Prüfen:
   - `pnpm test` (PGlite)
   - `TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres pnpm test:pg` (falls lokales Postgres vorhanden, sonst CI-Job „postgres“)
   - `pnpm db:generate` erzeugt danach **nichts** Neues.
   - `pnpm lint && pnpm typecheck`
7. `docs/architecture.md` (Tabelle Basisschema) und ggf. `docs/security.md` aktualisieren.

## Regeln

- Gemergte Migrationen nie ändern – nur neue anlegen.
- Kein `BYPASSRLS`, kein `SECURITY DEFINER` ohne ADR.
- Rollen-Schlüssel in Policies nur über `roleIn(...)`.
