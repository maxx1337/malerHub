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
| `packages/auth` | Anmeldung: Better Auth (Passkey), Einladungslinks, `authorize()`/`PERMISSIONS`, Session → `TenantContext`, Betreiber-Skript `pnpm auth:invite`. Browser-Client: `@malerhub/auth/client`. |
| `packages/shared` | Gemeinsamer Code ohne DB: Env-Prüfung (`./env`), Import-Vertrag WinWorker (`./winworker-import`). |
| `packages/sync-winworker` | Sync-Dienst fürs Büro: liest WinWorker nur lesend, sendet Schnappschüsse an die Import-API ([README](../packages/sync-winworker/README.md), [ADR 0013](adr/0013-winworker-sync-vertrag.md)). Abfragen bis 16.12.2026 Platzhalter, bis dahin Mock-Daten. |

### Exporte von `@malerhub/db`

- `@malerhub/db` – App-API: `createAppDatabase`, Typen, Schema, `writeAudit`.
- `@malerhub/db/admin` – Owner-Zugriff ohne Mandant (Migration, Seed, Skripte). **In `apps/*` verboten.**
- `@malerhub/db/import` – Import-API (`withImportKey`, `isValidKey`, `receive`, `receiveChunk`; Rolle `import_service`). In `apps/*` nur `src/server/db.ts`.
- `@malerhub/db/auth` – Anmeldeschicht (`withAuthService`, Rolle `auth_service`, `createDatabases`). In `apps/*` nur `src/server/db.ts`.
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
| `sessions` | Sitzungen (Better Auth). Ohne IP/Browserkennung | `auth_service`: alles; App: eigene, Admin/Büro auch die von Mitarbeitenden (nur IDs, keine Zeitstempel/Tokens), beenden |
| `passkeys` | öffentliche Passkey-Schlüssel | `auth_service`: alles; App: eigene, Admin/Büro sehen „eingerichtet“ und dürfen löschen (Büro nie bei Admins) |
| `accounts` | verknüpfte Anmeldedienste (Microsoft: `<Verzeichnis-ID>:<oid>`, keine Tokens) | `auth_service`: alles; App: eigene, Admin/Büro im Betrieb (ohne Tokens); lösen wie Passkeys (Büro nie bei Admins) |
| `verifications` | kurzlebige Prüfwerte (WebAuthn-Challenges), ohne `tenant_id` | nur `auth_service` |
| `import_api_keys` | API-Schlüssel der Import-API (nur Hash + Präfix) | Admin: sehen (ohne Hash), widerrufen; `import_service`: gültige Schlüssel per Hash finden; Anlage nur Betreiber |
| `import_runs` | Sync-Läufe je Entität (Blöcke, Zeilenzahl, Status `receiving`/`complete`/`held`) | Admin/Büro: sehen; `import_service`: alles im Mandanten des Schlüssels |
| `import_staging_rows` | empfangene Stammdaten (JSONB, Vertrag v1), nur neuester Schnappschuss | nur `import_service`; App kein Zugriff |
| `push_subscriptions` | Web-Push-Abos (Endpunkt + Schlüssel, ein Eintrag pro Gerät) | jede Person nur eigene (lesen/anlegen/löschen, kein UPDATE) – auch Admin sieht keine fremden |
| `entra_configs` | Microsoft-Anmeldung pro Betrieb (Verzeichnis, Client-ID, Secret AES-256-GCM-verschlüsselt) | `auth_service`: lesen; App: `admin` liest ohne Secret; schreiben nur Betreiber-Skript |
| `invitations` | Einladungslinks (nur Token-Hash, 24 h, einmalig) | Admin/Büro: anlegen/sehen/löschen im Betrieb (Büro nie für Admins); `auth_service`: einlösen (`used_at`) |

## Anmeldung (Strang 2, [ADR 0014](adr/0014-anmeldung.md))

```
Büro: /team → Person anlegen → „Einladungslink erstellen“ → QR-Code oder WhatsApp
Handy: /einladung#<token> → POST /api/auth/invite/start (Cookie) → Passkey anlegen (Fingerabdruck/Face ID) → angemeldet
Später: /anmelden → „Mit Passkey anmelden“
Erster Admin eines Betriebs: pnpm auth:invite --tenant <slug> --new-admin "Name"
```

Jede Seite/Server Action: `requireUser()`/`requirePermission()` → `TenantContext` → `db().withTenant(ctx, …)`.


## PWA (Strang 3, [ADR 0017](adr/0017-pwa-offline-push.md))

| Teil | Ort |
|---|---|
| Manifest, Icons | `apps/web/src/app/manifest.ts`, `public/icons/`, `src/app/apple-icon.png`, `src/app/icon.svg` |
| Service Worker | `apps/web/public/sw.js` (nur statische Dateien + `public/offline.html`; Push-Anzeige) |
| Registrierung, Outbox senden, Offline-Hinweis | `src/components/pwa-client.tsx` (im Root-Layout) |
| Upload-Outbox (IndexedDB/Dexie) | `src/lib/outbox/outbox.ts`; Vertrag `src/lib/outbox/protocol.ts`, Prüfung für Upload-Endpunkte `src/lib/outbox/server.ts` |
| Kamera (ohne Galerie, ohne EXIF) | `src/components/camera-capture.tsx` |
| Web Push | Client `src/app/geraet/push-settings.tsx`, Server `src/server/push.ts` + `push-actions.ts`, Prüfung `src/lib/push/subscription.ts` |
| Seite „Dieses Handy“ | `/geraet`: installieren, Benachrichtigungen, Kamera prüfen, wartende Uploads |

Foto hochladen in einem Modul:

```ts
// Client (nach CameraCapture):
await enqueueUpload({ ownerId: ctx.userId, url: "/api/<modul>/fotos", file: photo, fileName: "foto.jpg", fields: { … } });
// Server (Route Handler, POST): requireUser() → checkOutboxRequest(request.headers, ctx.userId)
// → 400/409 zurückgeben oder idempotencyKey speichern (unique), Wiederholungen mit 2xx beantworten.
```
