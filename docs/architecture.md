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
| `packages/sync-winworker` | Sync-Dienst fürs Büro: liest WinWorker nur lesend, sendet Schnappschüsse an die Import-API ([README](../packages/sync-winworker/README.md), [ADR 0013](adr/0013-winworker-sync-vertrag.md)). |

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

### Rollenprüfung (Regel)

Rechte stehen zentral in `packages/auth/src/permissions.ts`. Geprüft wird an zwei Stellen, zusätzlich zu RLS:

| Schicht | Regel |
|---|---|
| Service-Funktion `(db, ctx, input)` | Liest oder ändert sie fremde Daten, die nicht jede Rolle sehen darf: zuerst `authorize(ctx, "<recht>")` (wirft `ForbiddenError`). Nur eigene Zeilen (Filter auf `ctx.userId` + RLS): kein Recht. Für jede Rolle lesbar (z. B. Aushänge): kein Recht. Eigene und fremde Daten gemischt: fremde nur mit `can(...)`. Sammelfunktionen (Startseite, Suche, Zähler) zeigen je Teil nur, was `can(...)` erlaubt, ohne Fehler. |
| Seite | `requireUser()`, dann `if (!can(ctx, "<recht>")) return <NoAccess title="…" />`. Kein eigener Hinweistext. |
| Server Action | `permittedContext("<recht>")`, ohne Recht freundliche Meldung statt Fehler. |
| Route Handler | ohne Anmeldung 401, ohne Recht oder Modul 403/404. |

Die Zuordnung jeder Service-Funktion prüft `apps/web/src/server/roles.test.ts` (je Rolle gegen `PERMISSIONS`; neue Funktionen dort eintragen).

## Module

Feature-Ordner `apps/web/src/modules/<modul>`, eingetragen in der Registry `apps/web/src/modules/registry.ts`, pro Mandant aktivierbar über `tenants.settings.modules` (Betreiber: `pnpm db:module --tenant <slug> --enable <id>`). Seiten prüfen das mit `requireModule()` (`src/server/modules.ts`, sonst 404). Zusätzlich prüfen die Service-Funktionen der Module den Schalter selbst (`withModule` aus `src/server/module-guard.ts`, sonst `ModuleDisabledError`), damit ein weiterer Zugang wie MCP ein ausgeschaltetes Modul nicht nutzen kann.

Startseite „Heute“: Jedes Modul kann Aufgaben liefern (`modules/<modul>/today.ts`, Typ `TodayTask` in `modules/today.ts`), gesammelt in `server/today.ts` (dort auch WinWorker-Freigaben). Nur Anzahlen und eigene Aufgaben, keine Namen und keine Auswertung pro Person; Daten mit den Rechten der Person (RLS).

- **Führerscheinkontrolle** (`license-check`, Route `/fuehrerschein`): Büro legt Fahrer und Klassen fest; je Prüfzeitraum (Standard 6 Monate) Aufgabe + Push; Fahrer fotografiert Vorder-/Rückseite (Outbox, offline); Büro prüft über signierte URLs und bestätigt (Klassen, Ablaufdatum, Prüfdatum, Prüfer) oder lehnt mit Grund ab. **Nach Bestätigung werden die Fotos gelöscht.** Erinnerung nach 3/7 Tagen, danach Mail an die zuständige Büro-Person; Warnung vor Ablauf; Büro/Geschäftsführung sehen auf `/fuehrerschein` direkt die Fahrerliste mit Status und PDF-Nachweis (alte Adresse `/fuehrerschein/uebersicht` leitet weiter), die eigene Kontrolle darunter.
- **Aushänge** (`announcements`, Route `/aushaenge`, [ADR 0028](adr/0028-aushaenge.md)): Admin/Büro informieren alle im Betrieb (Überschrift, Text, anheften, optional „gilt bis“). Ohne Verfasser und ohne Lesebestätigung; „neu“ je Person nur für sich über `inbox_reads`. Push an alle außer der schreibenden Person per Job `announcements-tick`, ohne Inhalt; abgelaufene löscht der Job. Zähler am App-Symbol: `modules/badge-counts.ts` (Meldungen + Aushänge, gleiche Zahl in App und Push).
- **Baustellen** (kein Modul, immer an; Route `/baustellen`, Recht `sites.view`): Liste mit Suche aus den WinWorker-Stammdaten ([ADR 0024](adr/0024-stammdaten-uebernahme.md)); Baustelle sieht nur aktive, ohne Kunden; Straße und PLZ nur, wenn eingeplant ([ADR 0032](adr/0032-adresse-fuer-eingeplante-baustellen.md)).
- **Meldungen** (`reports`, Route `/meldungen`, [ADR 0025](adr/0025-meldungen.md)): jede Person meldet Mangel, Schaden, fehlendes Material oder Sonstiges, optional zu einer (aktiven) Baustelle und mit einem Foto; offline über die Outbox (`POST /api/meldungen`, Foto optional). Baustelle sieht eigene Meldungen, Admin/Büro/Geschäftsführung alle (`/meldungen/alle`, dort landen sie direkt von Start und Seitenleiste: `entryFor` in der Modul-Registry), Admin/Büro erledigen. Push an Admin/Büro per Job, erledigte werden nach 90 Tagen samt Foto gelöscht. Ohne Netz nach Kaltstart: statische Seite `/meldungen/neu` aus dem Cache des Service Workers, Daten nur aus IndexedDB `malerhub-offline` (`modules/reports/offline-store.ts`, [ADR 0026](adr/0026-offline-erfassung.md)).
- Geplant: Sicherheitsunterweisung (H5P), Wissensdatenbank (pgvector/RAG), Maschinen und Material.

## Hintergrund-Jobs ([ADR 0019](adr/0019-hintergrund-jobs.md))

pg-boss im Next.js-Prozess (`src/instrumentation.ts` → `src/server/jobs.ts`, an mit `JOBS_ENABLED`). Handler sind reine Funktionen mit Abhängigkeiten (`jobs`, `storage`, `mailer`, `push`, `now`) und werden in Vitest direkt aufgerufen.

| Queue | Zeitplan | Handler |
|---|---|---|
| `license-check-tick` | alle 30 min (+ sofort nach Änderungen, gedrosselt) | `modules/license-check/jobs.ts`: Aufgaben, Erinnerungen, Eskalation, Ablaufwarnung, Ablehnung melden, Fotos löschen |
| `winworker-apply` | sofort nach vollständigem Import oder Freigabe (Queue `stately`), sonst alle 15 min | `server/winworker-apply.ts`: neuesten WinWorker-Stand von Kunden und Baustellen übernehmen, fehlende Baustellen inaktiv setzen, fehlende Kunden löschen ([ADR 0024](adr/0024-stammdaten-uebernahme.md)) |
| `announcements-tick` | sofort nach neuem Aushang (Queue `stately`), sonst alle 15 min | `modules/announcements/jobs.ts`: alle, für die der Aushang neu ist, per Push informieren (ohne Inhalt, höchstens einmal); in allen Betrieben abgelaufene Aushänge löschen |
| `reminders-tick` | alle 5 min | `modules/reports/reminders-job.ts`: fällige Erinnerungen („Erinnere mich in …“) als Push ohne Inhalt zustellen und löschen; Ruhezeiten werden beachtet (die Erinnerung kommt danach) |
| `quiet-hours-release` | alle 15 min | `modules/quiet-release-job.ts`: Personen, deren Ruhezeit vorbei ist und für die etwas zurückgehalten wurde, einen Sammel-Hinweis ohne Inhalt schicken ([ADR 0029](adr/0029-ruhezeiten.md)) |
| `reports-tick` | sofort nach neuer Meldung (Queue `stately`), sonst alle 15 min | `modules/reports/jobs.ts`: Admin/Büro per Push über neue Meldungen informieren (ohne Inhalt, höchstens einmal); meldende Person über Erledigung informieren (ohne Inhalt, einmal je Erledigung, nur letzte 24 h); in allen Betrieben erledigte nach 90 Tagen samt Foto löschen, verwaiste Fotos entfernen |
| `cleanup-daily` | 03:15 | `server/cleanup-job.ts`: in allen Betrieben (auch gesperrten) abgelaufene Sitzungen und offene Einladungen, Push-Abos gesperrter Personen, Audit-Einträge älter als 12 Monate |

Fotospeicher: `src/server/storage` (`local`/`s3`, signierte URLs). Mail: `src/server/mail.ts` (`log` oder SMTP, ADR 0020).

## Live-Aktualisierung

Seiten mit Fremdänderungen (Meldungen, Führerschein) enthalten `LiveRefresh`: öffnet `GET /api/live?topics=…` (Server-Sent Events, nur mit Anmeldung) und ruft bei einem Ereignis `router.refresh()` auf. Speichernde Stellen (Upload-Endpunkte, Server Actions) rufen `publishAfterResponse(tenantId, topic)` (`server/live.ts`, erst nach der Antwort, sonst lädt die Seite mitten in der Server Action neu). Ereignisse enthalten nur das Thema, nie Daten; Rechte prüft die Seite beim Neuladen. Verteiler im Speicher des Prozesses: gilt nur für eine App-Instanz, bei mehreren Instanzen auf Postgres LISTEN/NOTIFY umstellen. Neue Seiten: `LiveRefresh` einbauen; neue Themen in `LIVE_TOPICS`. Nicht in der statischen Erfassungsseite `/meldungen/neu`.

## Datenbank-Basisschema

| Tabelle | Inhalt | RLS (app_user) |
|---|---|---|
| `roles` | feste Rollen (global) | nur lesen |
| `tenants` | Betriebe | eigener Mandant lesen; `admin` darf nur `name` ändern (Status, Slug, Einstellungen/Module pflegt der Betreiber) |
| `users` | Mitarbeitende (minimal: Name, E-Mail, Rolle, Status; E-Mail eindeutig pro Mandant ohne Groß-/Kleinschreibung) | `admin/office/management`: alle im Mandanten; `worker`: nur sich (alle auch mit Recht `reports.view` oder `license.view`); anlegen/ändern `admin/office` (Büro nie → Admin); löschen `admin` (App: nur gesperrte Personen ohne Führerscheinkontrollen; `license_checks.user_id` ohne Kaskade) |
| `audit_log` | wer hat was wann angesehen/geändert | lesen nur `admin` (keine Auswertung durch Vorgesetzte); anhängen nur im eigenen Namen; kein UPDATE/DELETE; `job_service`: Einträge älter als 12 Monate löschen (liest nur `id`, `tenant_id`, `occurred_at`) |
| `sessions` | Sitzungen (Better Auth). Ohne IP/Browserkennung | `auth_service`: alles; App: eigene, Admin/Büro auch die von Mitarbeitenden (Büro nie die von Admins) (nur IDs, keine Zeitstempel/Tokens), beenden |
| `passkeys` | öffentliche Passkey-Schlüssel | `auth_service`: alles; App: eigene, Admin/Büro sehen „eingerichtet“ und dürfen löschen (Büro nie bei Admins) |
| `accounts` | verknüpfte Anmeldedienste (Microsoft: `<Verzeichnis-ID>:<oid>`, keine Tokens) | `auth_service`: alles; App: eigene, Admin/Büro im Betrieb (ohne Tokens); lösen wie Passkeys (Büro nie bei Admins) |
| `verifications` | kurzlebige Prüfwerte (WebAuthn-Challenges), ohne `tenant_id` | nur `auth_service` |
| `import_api_keys` | API-Schlüssel der Import-API (nur Hash + Präfix) | Admin: sehen (ohne Hash), widerrufen; `import_service`: gültige Schlüssel per Hash finden; Anlage nur Betreiber (Skript oder `operator_service`) |
| `import_runs` | Sync-Läufe je Entität (Blöcke, Zeilenzahl, Status `receiving`/`complete`/`held`, `applied_at`) | Admin/Büro: sehen; Admin: `held` freigeben (nur `status` → `complete`) oder verwerfen; `import_service`: alles im Mandanten des Schlüssels; `job_service`: vollständige lesen, `applied_at` setzen; `operator_service`: im gewählten Betrieb lesen, ohne `run_id` ([ADR 0033](adr/0033-betreiber-uebersicht.md)) |
| `import_staging_rows` | empfangene Stammdaten (JSONB, Vertrag v1), nur neuester Schnappschuss | `import_service`; `job_service`: nur lesen, nur vollständige Läufe; App kein Zugriff |
| `customers` | Kunden aus WinWorker (externe ID, Name), nur solange sie eine aktive Baustelle haben | lesen `admin/office/management` (Ansehen im Audit-Log, nur Anzahl); `worker` nichts; schreiben/löschen nur `job_service` |
| `sites` | Baustellen aus WinWorker (Nummer, Bezeichnung, Adresse, Kunde, Zeitraum, aktiv) | lesen `admin/office/management` alle, `worker` nur aktive; schreiben nur `job_service` (kein DELETE) |
| `employees` | Mitarbeitende aus WinWorker (externe ID, Personalnummer, Name, aktiv), Schnappschuss | lesen `admin/office`; schreiben/löschen nur `job_service` |
| `employee_links` | Zuordnung App-Konto ↔ WinWorker-Mitarbeiter (je eine, ADR 0032) | lesen `admin/office` alle, sonst nur die eigene; setzen/ändern/lösen `admin/office` (Konto muss zum Betrieb gehören) |
| `site_assignments` | Einteilung (Mitarbeiter, Baustelle, Tag von/bis), Schnappschuss | lesen `admin/office/management` alle, `worker` nur die eigene (über `employee_links`); schreiben nur `job_service` |
| `site_contacts` | Ansprechpartner der Baustelle (Name, Telefon), Schnappschuss | lesen `admin/office/management` alle, `worker` nur bei eigener Einteilung heute bis +7 Tage (Europe/Berlin); schreiben nur `job_service` |
| `site_items`, `site_materials` | Leistungen und Material je Baustelle (ohne Preise), Schnappschuss | lesen `admin/office/management` alle, `worker` für aktive Baustellen; schreiben nur `job_service` |
| `reports` | Meldungen: Art, Text, optional Baustelle und Foto (Speicherschlüssel), Status, meldende Person (`ON DELETE SET NULL`), Idempotency-Key | `admin/office/management` oder Recht `reports.view`: alle; sonst nur eigene; anlegen nur im eigenen Namen, offen, zu sichtbarer Baustelle; erledigen `admin/office` oder Recht `reports.manage` (nur Status- und Antwort-Spalten); kein DELETE; `job_service`: lesen, `notified_at`, `done_notified_at` und `thumb_key` setzen, erledigte löschen |
| `push_subscriptions` | Web-Push-Abos (Endpunkt + Schlüssel, ein Eintrag pro Gerät) | jede Person nur eigene (lesen/anlegen/löschen, kein UPDATE) – auch Admin sieht keine fremden |
| `announcements` | Aushänge: Überschrift, Text, angeheftet, „gilt bis“ | lesen alle im Betrieb; anlegen/ändern/löschen `admin/office` oder Recht `announcements.manage`; `job_service`: lesen, `notified_at` setzen, abgelaufene löschen |
| `reminders` | „Erinnere mich in …“ zu einer Meldung | jede Person nur eigene Zeilen (anlegen nur zu sichtbarer Meldung, ändern nur `remind_at`); `job_service`: lesen, zustellen und löschen |
| `inbox_reads` | Zeitpunkt „Eingang zuletzt angesehen“ je Person (`reports`, `announcements`), Grundlage für den Zähler am App-Symbol | jede Person nur eigene (lesen/anlegen/ändern, kein DELETE); Job-Dienst liest im Betrieb für den Push-Zähler |
| `push_mutes` | Push-Themen, die eine Person für sich abgeschaltet hat (`reports-new`, `reports-done`, `announcements`; Zeile = aus) | jede Person nur eigene (lesen/anlegen/löschen); Job-Dienst liest im Betrieb und filtert Empfänger (`modules/push-mutes.ts`) |
| `push_quiet_hours` | Ruhezeit je Person (Von/Bis, Wochenende, an/aus; ohne Zeile Standard 20–6 Uhr und Wochenende) und `held_at` (seit wann ein Hinweis wartet) | jede Person nur eigene (lesen/anlegen/ändern, nie `held_at`); Job-Dienst liest im Betrieb, legt Zeilen an und setzt nur `held_at` |
| `entra_configs` | Microsoft-Anmeldung pro Betrieb (Verzeichnis, Client-ID, Secret AES-256-GCM-verschlüsselt) | `auth_service`: lesen; App: `admin` liest ohne Secret; schreiben nur Betreiber (Skript oder `operator_service`) |
| `invitations` | Einladungslinks (nur Token-Hash, 24 h, einmalig) | Admin/Büro: anlegen/sehen/löschen im Betrieb (Büro nie für Admins); `auth_service`: einlösen (`used_at`); `job_service`: abgelaufene löschen |
| `tenant_domains` | Eigene Adresse eines Betriebs mit TXT-Prüfwert und Bestätigung ([ADR 0022](adr/0022-eigene-domains.md)) | `auth_service`: lesen (Host → Betrieb); App/Jobs: eigene ohne Prüfwert; schreiben nur `operator_service` |
| `operators`, `operator_sessions`, `operator_passkeys` | Betreiber-Konten und deren Anmeldung, global ohne `tenant_id` ([ADR 0021](adr/0021-betreiber-oberflaeche.md)) | App kein Zugriff; `auth_service`: Anmeldung; `operator_service`: nur eigene Zeile; Anlage per `pnpm auth:operator` |
| `license_check_settings` | Führerschein: Prüfzeitraum, Fristen, zuständige Büro-Person (eine Zeile je Betrieb) | lesen `admin/office/management` oder Recht `license.view`; ändern `admin/office` oder `license.manage`; `job_service`: lesen |
| `license_drivers` | wer fährt, welche Klassen nötig | `admin/office/management` oder `license.view`: alle; sonst nur sich; pflegen `admin/office` oder `license.manage`; `job_service`: lesen |
| `role_permissions` | zusätzlich freigeschaltete Rechte je Rolle (nur `management`/`worker`, nur Rechte aus `GRANTABLE_PERMISSIONS`, [ADR 0031](adr/0031-konfigurierbare-rechte.md)) | lesen alle im Betrieb; anlegen/löschen `admin`; CHECK auf Recht und Rolle |
| `user_permissions` | Zuständigkeiten: zusätzlich freigeschaltete Rechte je Person (ADR 0031) | lesen eigene Person und `admin`; anlegen (nur Personen des Betriebs)/löschen `admin`; CHECK auf Recht |
| `license_checks` | eine Prüfung je Fahrer und Zeitraum: Status, Erinnerungs-Zeitstempel, Ergebnis (Prüfdatum, Prüfer, Klassen, Ablaufdatum) | wie `license_drivers`; anlegen `admin/office`, `license.manage` oder `license.review`; prüfen `admin/office` oder `license.review`, nie die eigene; `job_service`: lesen, anlegen, Zeitstempel setzen, geprüfte nach Ablauf der Aufbewahrung löschen |
| `license_check_photos` | Verweis auf Fotos (Speicherschlüssel), nur bis zur Bestätigung | Fahrer: eigene hochladen; `admin/office`, `license.manage`, `license.review`: sehen; verwerfen wie prüfen; löschen nur verworfene; `job_service`: lesen/löschen |

## Anmeldung ([ADR 0014](adr/0014-anmeldung.md))

```
Büro: /team → Person anlegen → „Einladungslink erstellen“ → QR-Code oder WhatsApp
Handy: /einladung#<token> → POST /api/auth/invite/start (Cookie) → Passkey anlegen (Fingerabdruck/Face ID) → angemeldet
Später: /anmelden → „Mit Passkey anmelden“
Erster Admin eines Betriebs: pnpm auth:invite --tenant <slug> --new-admin "Name"
```

Jede Seite/Server Action: `requireUser()`/`requirePermission()` → `TenantContext` → `db().withTenant(ctx, …)`.


## PWA ([ADR 0017](adr/0017-pwa-offline-push.md))

| Teil | Ort |
|---|---|
| Manifest, Icons | `apps/web/src/app/manifest.ts`, `public/icons/`, `src/app/apple-icon.png`, `src/app/icon.svg` |
| Service Worker | `apps/web/public/sw.js` (nur statische Dateien + `public/offline.html` + Erfassungsseite `/meldungen/neu` nach ADR 0026; Push-Anzeige) |
| Registrierung, Outbox senden, Offline-Hinweis | `src/components/pwa-client.tsx` (im Root-Layout) |
| Upload-Outbox (IndexedDB/Dexie) | `src/lib/outbox/outbox.ts`; Vertrag `src/lib/outbox/protocol.ts`, Prüfung für Upload-Endpunkte `src/lib/outbox/server.ts` |
| Offline-Erfassung von Meldungen | Seite `src/app/meldungen/neu`, lokale Daten `src/modules/reports/offline-store.ts` (abgelegt auf `/meldungen`, gelöscht beim Abmelden und wenn eine andere Person angemeldet ist) |
| Kamera (Live-Aufnahme, ohne EXIF, 4K angefordert) | `src/components/camera-capture.tsx` |
| Foto aus Galerie/Kamera-App neu erzeugen (ohne EXIF, höchstens 4096 px) | `src/lib/photo-normalize.ts` |
| Vorschaubild (480 px, `sharp`) | `src/server/thumbnail.ts`, erzeugt vom Meldungen-Job |
| Sync-Zustand je Eintrag („wird gesendet“, „nicht gesendet“) | `src/lib/outbox/sync-state.ts`, `modules/reports/components/pending-reports.tsx` |
| Web Push | Client `src/app/geraet/push-settings.tsx`, Server `src/server/push.ts` (Versand), `push-subscriptions.ts` (Abos) + `push-actions.ts` (Adapter), Prüfung `src/lib/push/subscription.ts` |
| Seite „Dieses Gerät“ (Überschrift „Dieses Handy“) | `/geraet`: installieren, Benachrichtigungen, Kamera prüfen, wartende Uploads |

Foto hochladen in einem Modul (Foto optional, z. B. Meldungen: `readPhotoUpload(request, ctx.userId, { optional: true })`, Client `enqueueUpload` ohne `file`):

```ts
// Client (nach CameraCapture):
await enqueueUpload({ ownerId: ctx.userId, url: "/api/<modul>/fotos", file: photo, fileName: "foto.jpg", fields: { … } });
// Server (Route Handler, POST): requireUser() → readPhotoUpload(request, ctx.userId) (src/server/uploads.ts:
// Outbox-Prüfung, max. 10 MB, nur JPEG) → idempotencyKey speichern (unique), Wiederholungen mit 2xx beantworten.
```
