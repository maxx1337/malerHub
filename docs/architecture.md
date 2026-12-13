# Architektur

```
[Handy/Browser PWA] ──HTTPS──> [Caddy] ──> [Next.js App + API] ──> [Postgres] [S3 Fotos] [pg-boss]
                                                 ▲
                                                 │ HTTPS, nur ausgehend vom Büro, API-Key
                                   [Sync-Dienst im Büro] ──read-only──> [WinWorker SQL Server]
```

## Pakete

| Pfad | Zweck |
|---|---|
| `apps/web` | Next.js (App Router), UI + API. DB-Zugriff nur über `src/server/db.ts` → `withTenant`. |
| `packages/db` | Drizzle-Schema, Policies, Migrationen, `withTenant`, Seed, Test-Helfer, PGlite-Dev-Server. |
| `packages/shared` | Gemeinsamer Code ohne DB: Env-Prüfung (`./env`), Import-Vertrag WinWorker (`./winworker-import`). |
| `packages/sync-winworker` | Sync-Dienst fürs Büro: liest WinWorker nur lesend, sendet Schnappschüsse an die Import-API ([README](../packages/sync-winworker/README.md), [ADR 0013](adr/0013-winworker-sync-vertrag.md)). Abfragen bis 16.12.2026 Platzhalter, bis dahin Mock-Daten. |

### Exporte von `@malerhub/db`

- `@malerhub/db` – App-API: `createAppDatabase`, Typen, Schema, `writeAudit`.
- `@malerhub/db/admin` – Owner-Zugriff ohne Mandant (Migration, Seed, Skripte). **In `apps/*` verboten.**
- `@malerhub/db/testing` – `createTestDatabase()`, `SEED`, `seedContext()`, `queryRows()`.

## Mandanten

- Ein Mandant (`tenants`) = ein Betrieb. Betriebsspezifisches nur in `tenants.settings` bzw. Daten, nie im Code.
- Jede fachliche Tabelle hat `tenant_id` + RLS. Details: [security.md](security.md), [ADR 0005](adr/0005-rls-zusaetzlich.md).

## Rollen

`admin`, `office` (Büro), `management` (Geschäftsführung), `worker` (Baustelle). Eine Rolle pro Person ([ADR 0011](adr/0011-rollen.md)).

## Module (geplant)

Feature-Ordner, pro Mandant aktivierbar über eine Modul-Registry (`tenants.settings.modules`).
Geplant: Führerscheinkontrolle (MVP), Sicherheitsunterweisung (H5P), Wissensdatenbank (pgvector/RAG), Meldungen, Maschinen und Material.
Die Registry selbst entsteht mit dem ersten Modul (Strang 4).

## Datenbank-Basisschema

| Tabelle | Inhalt | RLS (app_user) |
|---|---|---|
| `roles` | feste Rollen (global) | nur lesen |
| `tenants` | Betriebe | eigener Mandant lesen; `admin` darf nur `name` ändern (Status, Slug, Einstellungen/Module pflegt der Betreiber) |
| `users` | Mitarbeitende (minimal: Name, E-Mail, Rolle, Status; E-Mail eindeutig pro Mandant ohne Groß-/Kleinschreibung) | `admin/office/management`: alle im Mandanten; `worker`: nur sich; anlegen/ändern `admin/office` (Büro nie → Admin); löschen `admin` |
| `audit_log` | wer hat was wann angesehen/geändert | lesen nur `admin` (keine Auswertung durch Vorgesetzte); anhängen nur im eigenen Namen; kein UPDATE/DELETE |
