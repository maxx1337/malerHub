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
| `packages/auth` | Anmeldung: Better Auth (Passkey), Einladungslinks, `authorize()`/`PERMISSIONS`, Session → `TenantContext`, Provider-Skript `pnpm auth:invite`. Browser-Client: `@malerhub/auth/client`. |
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

Feature-Ordner `apps/web/src/modules/<modul>`, eingetragen in der Registry `apps/web/src/modules/registry.ts`, pro Mandant aktivierbar über `tenants.settings.modules` (Provider: `pnpm db:module --tenant <slug> --enable <id>`). Seiten prüfen das mit `requireModule()` (`src/server/modules.ts`, sonst 404). Zusätzlich prüfen die Service-Funktionen der Module den Schalter selbst (`withModule` aus `src/server/module-guard.ts`, sonst `ModuleDisabledError`), damit ein weiterer Zugang wie MCP ein ausgeschaltetes Modul nicht nutzen kann.

Startseite „Heute“: Jedes Modul kann Aufgaben liefern (`modules/<modul>/today.ts`, Typ `TodayTask` in `modules/today.ts`), gesammelt in `server/today.ts` (dort auch WinWorker-Freigaben). Nur Anzahlen und eigene Aufgaben, keine Namen und keine Auswertung pro Person; Daten mit den Rechten der Person (RLS).

- **Führerscheinkontrolle** (`license-check`, Route `/fuehrerschein`): Büro legt Fahrer und Klassen fest; je Prüfzeitraum (Standard 6 Monate) Aufgabe + Push; Fahrer fotografiert Vorder-/Rückseite (Outbox, offline); Fotos liegen verschlüsselt im Speicher ([security.md](security.md)); Büro prüft über signierte URLs und bestätigt (Klassen, Ablaufdatum, Prüfdatum, Prüfer) oder lehnt mit Grund ab. **Nach Bestätigung werden die Fotos gelöscht.** Erinnerung nach 3/7 Tagen, danach Mail an die zuständige Büro-Person; Warnung vor Ablauf; Büro/Geschäftsführung sehen auf `/fuehrerschein` direkt die Fahrerliste mit Status und PDF-Nachweis (alte Adresse `/fuehrerschein/uebersicht` leitet weiter), die eigene Kontrolle darunter.
- **Aushänge** (`announcements`, Route `/aushaenge`, [ADR 0028](adr/0028-aushaenge.md)): Admin/Büro informieren alle im Betrieb (Überschrift, Text, anheften, optional „gilt bis“ und ein Bild). Ohne Verfasser und ohne Lesebestätigung je Person (Anzahl für alle, die schreiben, [ADR 0043](adr/0043-weitere-pushes-und-lesehaekchen.md)); „neu“ je Person nur für sich über `inbox_reads`. Push an alle außer der schreibenden Person per Job `announcements-tick`, ohne Inhalt; abgelaufene löscht der Job. Zähler am App-Symbol: `modules/badge-counts.ts` (Meldungen + Aushänge, gleiche Zahl in App und Push).
- **Baustellen** (kein Modul, immer an; Route `/baustellen`, Recht `sites.view`): Liste mit Suche aus den WinWorker-Stammdaten ([ADR 0024](adr/0024-stammdaten-uebernahme.md)); Baustelle sieht nur aktive, ohne Kunden; Straße und PLZ nur, wenn eingeplant ([ADR 0032](adr/0032-adresse-fuer-eingeplante-baustellen.md)).
- **Meldungen** (`reports`, Route `/meldungen`, [ADR 0025](adr/0025-meldungen.md)): jede Person meldet Mangel, Schaden, fehlendes Material oder Sonstiges, optional zu einer (aktiven) Baustelle und mit einem Foto; offline über die Outbox (`POST /api/meldungen`, Foto optional). Baustelle sieht eigene Meldungen, Admin/Büro/Geschäftsführung alle (`/meldungen/alle`, dort landen sie direkt von Start und Seitenleiste: `entryFor` in der Modul-Registry), Admin/Büro erledigen. Push an Admin/Büro per Job, erledigte werden nach 90 Tagen samt Foto gelöscht. Ohne Netz nach Kaltstart: statische Seite `/meldungen/neu` aus dem Cache des Service Workers, Daten nur aus IndexedDB `malerhub-offline` (`modules/reports/offline-store.ts`, [ADR 0026](adr/0026-offline-erfassung.md)).
- **Unterweisungen** (`training`, Route `/unterweisungen`, [ADR 0035](adr/0035-sicherheitsunterweisung.md)): Büro legt Themen an (Text mit Quiz oder SCORM-1.2-Paket), veröffentlicht Fassungen und weist Personen mit Termin zu. Ablauf je Person: Inhalt, Gespräch, Unterschrift, danach wiederkehrend. Startinhalte: `templates.ts` (Standardthemen, werden als Entwurf übernommen) und `free-packages.ts` (nur Links). Rechte `training.view/manage/instruct`. Stand und Fristen rechnet `modules/training/domain.ts` (reine Funktionen). Pakete: Upload in Teilen (`/api/unterweisungen/pakete`), `scorm.ts` prüft und entpackt, `/lernpaket/<schlüssel>/…` liefert abgeschottet aus ([security.md](security.md#lernpakete-adr-0035)). Nicht offline.
- Geplant: Wissensdatenbank (pgvector/RAG), Maschinen und Material.

## Hintergrund-Jobs ([ADR 0019](adr/0019-hintergrund-jobs.md))

pg-boss im Next.js-Prozess (`src/instrumentation.ts` → `src/server/jobs.ts`, an mit `JOBS_ENABLED`). Handler sind reine Funktionen mit Abhängigkeiten (`jobs`, `storage`, `mailer`, `push`, `now`) und werden in Vitest direkt aufgerufen.

| Queue | Zeitplan | Handler |
|---|---|---|
| `license-check-tick` | alle 30 min (+ sofort nach Änderungen, gedrosselt) | `modules/license-check/jobs.ts`: Aufgaben, Erinnerungen, Eskalation, Ablaufwarnung, Ablehnung melden, Fotos löschen; Admin/Büro über eingereichte Fotos, die zuständige Person über Überfälliges ([ADR 0043](adr/0043-weitere-pushes-und-lesehaekchen.md)) |
| `winworker-apply` | sofort nach vollständigem Import oder Freigabe (Queue `stately`), sonst alle 15 min | `server/winworker-apply.ts`: neuesten WinWorker-Stand von Kunden und Baustellen übernehmen, fehlende Baustellen inaktiv setzen, fehlende Kunden löschen ([ADR 0024](adr/0024-stammdaten-uebernahme.md)); Personen über geänderte Einteilung (heute, morgen) und Admins über zurückgehaltene Importe informieren (`server/winworker-notices.ts`) |
| `announcements-tick` | sofort nach neuem Aushang (Queue `stately`), sonst alle 15 min | `modules/announcements/jobs.ts`: alle, für die der Aushang neu ist, per Push informieren (ohne Inhalt, höchstens einmal); in allen Betrieben abgelaufene Aushänge samt Bild löschen, offene Löschaufträge für Bilddateien abarbeiten, Dateien ohne Aushang nach einer Stunde entfernen; nach einer Änderung nur mit „Alle erneut benachrichtigen“ |
| `reminders-tick` | alle 5 min | `modules/reports/reminders-job.ts`: fällige Erinnerungen („Erinnere mich in …“) als Push ohne Inhalt zustellen und löschen; Ruhezeiten werden beachtet (die Erinnerung kommt danach) |
| `quiet-hours-release` | alle 15 min | `modules/quiet-release-job.ts`: Personen, deren Ruhezeit vorbei ist und für die etwas zurückgehalten wurde, einen Sammel-Hinweis ohne Inhalt schicken ([ADR 0029](adr/0029-ruhezeiten.md)) |
| `reports-tick` | sofort nach neuer Meldung (Queue `stately`), sonst alle 15 min | `modules/reports/jobs.ts`: Admin/Büro per Push über neue Meldungen informieren (ohne Inhalt, höchstens einmal); meldende Person über Erledigung informieren (ohne Inhalt, einmal je Erledigung, nur letzte 24 h); in allen Betrieben erledigte nach 90 Tagen samt Foto löschen, verwaiste Fotos entfernen (Suche höchstens einmal am Tag je Betrieb, nach Löschfehlern beim nächsten Lauf); ebenso bei „In Arbeit“; Admin/Büro einmal, wenn eine Meldung 3 Tage offen ist |
| `training-tick` | sofort nach Zuweisung oder Antwort, sonst alle 30 min | `modules/training/jobs.ts`: fällige und überfällige Unterweisungen und Antworten je einmal per Push melden (ohne Thema und Inhalt); in allen Betrieben Löschfristen, aussortierte Lernpakete und abgebrochene Uploads; Admin/Büro über Rückfragen und offene Gespräche, die Person nach dem Gespräch zum Unterschreiben |
| `cleanup-daily` | 03:15 | `server/cleanup-job.ts`: in allen Betrieben (auch gesperrten) abgelaufene Sitzungen und offene Einladungen, Push-Abos gesperrter Personen, Audit-Einträge älter als 12 Monate |

Fotospeicher: `src/server/storage` (`local`/`s3`, signierte URLs). Mail: `src/server/mail.ts` (`log` oder SMTP, ADR 0020).

## Live-Aktualisierung

Seiten mit Fremdänderungen (Meldungen, Führerschein, Aushänge, Unterweisungen) enthalten `LiveRefresh`: öffnet `GET /api/live?topics=…` (Server-Sent Events, nur mit Anmeldung) und ruft bei einem Ereignis `router.refresh()` auf. Speichernde Stellen (Upload-Endpunkte, Server Actions) rufen `publishAfterResponse(tenantId, topic)` (`server/live.ts`, erst nach der Antwort, sonst lädt die Seite mitten in der Server Action neu). Ereignisse enthalten nur das Thema, nie Daten; Rechte prüft die Seite beim Neuladen. Verteiler im Speicher des Prozesses: gilt nur für eine App-Instanz, bei mehreren Instanzen auf Postgres LISTEN/NOTIFY umstellen. Neue Seiten: `LiveRefresh` einbauen; neue Themen in `LIVE_TOPICS`. Nicht in der statischen Erfassungsseite `/meldungen/neu`.

## Datenbank

Tabellen, Inhalt und RLS: [datenbank.md](datenbank.md).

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
| Manifest, Icons | `apps/web/src/app/manifest.webmanifest/route.ts`, `src/lib/brand-meta.ts` (Kopfdaten und Manifest je Betrieb, [ADR 0034](adr/0034-erscheinungsbild.md)), Standard-Icons in `public/icons/` |
| Service Worker | `apps/web/public/sw.js` (nur statische Dateien + `public/offline.html` + Erfassungsseite `/meldungen/neu` nach ADR 0026; Push-Anzeige) |
| Registrierung, Outbox senden, Offline-Hinweis | `src/components/pwa-client.tsx` (im Root-Layout) |
| Upload-Outbox (IndexedDB/Dexie) | `src/lib/outbox/outbox.ts`; Vertrag `src/lib/outbox/protocol.ts`, Prüfung für Upload-Endpunkte `src/lib/outbox/server.ts` |
| Offline-Erfassung von Meldungen | Seite `src/app/meldungen/neu`, lokale Daten `src/modules/reports/offline-store.ts` (abgelegt auf `/meldungen`, gelöscht beim Abmelden und wenn eine andere Person angemeldet ist) |
| Kamera (Live-Aufnahme, ohne EXIF, 4K angefordert) | `src/components/camera-capture.tsx` |
| Foto aus Galerie/Kamera-App neu erzeugen (ohne EXIF, höchstens 4096 px) | `src/lib/photo-normalize.ts` |
| Vorschaubild (480 px, `sharp`) | `src/server/thumbnail.ts`, erzeugt vom Meldungen-Job, bei Aushängen gleich beim Upload |
| Foto wählen (Kamera, Galerie, Vorschau, entfernen) | `src/components/photo-field.tsx` |
| Hochgeladenes JPEG ganz prüfen und ohne Metadaten neu erzeugen | `src/server/jpeg-upload.ts` |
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

## Verbindliche Regeln im Detail

Gehört zu [AGENTS.md](../AGENTS.md#architektur) und ist genauso verbindlich.

- Monorepo (pnpm): `apps/web`, `packages/db`, `packages/auth`, `packages/shared`, `packages/sync-winworker`.
- Hybrid: App + Daten in der Cloud; im Büro nur Sync-Dienst (nur ausgehend, API-Key pro Tenant → Import-API → Staging-Tabellen).
- Rollen: `admin`, `office`, `management`, `worker` (eine pro Person).
- Audit-Log für Ansehen/Ändern sensibler Daten (`writeAudit`, nur IDs, keine Inhalte).
- **Mandantentrennung doppelt:** App-Autorisierung **und** Postgres-RLS. Jede Tabelle: `tenant_id`, `ENABLE`+`FORCE RLS`, Policies via `pgPolicy`. Ausnahmen ohne `tenant_id` nur für globale Tabellen ohne Mandantendaten (`roles`, `verifications` – letztere nur für `auth_service`; Provider-Konten `operators`, `operator_sessions`, `operator_passkeys` nur für `auth_service`/`operator_service`). App nutzt Rolle `app_user` (kein Superuser/BYPASSRLS).
- **DB-Zugriff in der App nur so:** `db().withTenant({ tenantId, userId, role }, (tx) => …)` (setzt `SET LOCAL ROLE app_user` + `app.tenant_id`/`app.user_id`/`app.role`). Roher Zugriff ist in `apps/*` per Biome verboten. Ausnahme Anmeldeschicht: Better Auth nutzt Rolle `auth_service` über `@malerhub/db/auth` (nur `apps/web/src/server/db.ts`). Ausnahme Import-API: Rolle `import_service` über `@malerhub/db/import` (nur `server/db.ts`, dort `importDb()`). Ausnahme Hintergrund-Jobs: Rolle `job_service` (immer pro Mandant) und `job_queue` (pg-boss) über `@malerhub/db/jobs` (nur `server/db.ts`, dort `jobsDb()`/`newJobQueue()`). Ausnahme Provider-Oberfläche: Rolle `operator_service` über `@malerhub/db/operator` (nur `server/db.ts`, dort `operatorDb()`; Seiten unter `/provider` beginnen mit `requireOperator()`, nur auf dem Host von `OPERATOR_URL`, [ADR 0021](adr/0021-betreiber-oberflaeche.md)).
- **Eigene Adressen ([ADR 0022](adr/0022-eigene-domains.md)):** Better Auth nur über `authForHost()` (`server/auth.ts`, eine Instanz je bestätigter Domain, Passkeys pro Domain). Links an Personen eines Betriebs mit `tenantAppUrl()`, nie direkt `APP_URL`.
- **PWA ([ADR 0017](adr/0017-pwa-offline-push.md)):** Service Worker `apps/web/public/sw.js` cacht nur statische Dateien (nie Seiten/Daten; einzige Ausnahme die Erfassungsseite `/meldungen/neu` ohne Serverdaten, [ADR 0026](adr/0026-offline-erfassung.md); bei Änderung `VERSION` erhöhen und den E2E-Test `offline-erfassung.spec.ts` laufen lassen). **CSP:** Nonce pro Anfrage im Proxy (`src/proxy.ts`, `lib/csp.ts`), daher werden alle Seiten dynamisch gerendert (`connection()` im Root-Layout); kein `force-static`, kein `'unsafe-inline'` für Skripte. Führerscheinfotos nur über `CameraCapture` (Live-Aufnahme, keine Galerie); andere Fotos (z. B. Meldungen) dürfen auch aus Galerie oder Kamera-App kommen, werden aber immer auf dem Handy neu erzeugt (ohne EXIF/GPS). Alle Fotos über `enqueueUpload` (Outbox), einzige Ausnahme ein neues Bild an einem bestehenden Aushang (Bearbeiten nur mit Netz, [ADR 0028](adr/0028-aushaenge.md)); Upload-Endpunkte prüfen `checkOutboxRequest`. Push-Texte ohne Personendaten. Offline nur neu erfassen, nicht bearbeiten; Offline-Bearbeitung erst nach ADR mit Konfliktregeln ([docs/offline-und-dateien.md](offline-und-dateien.md)).
- **Module & Jobs ([ADR 0019](adr/0019-hintergrund-jobs.md)):** Registry `apps/web/src/modules/registry.ts`, Aktivierung pro Betrieb in `tenants.settings.modules`, Seiten prüfen `requireModule()`. pg-boss läuft im Next-Prozess (`JOBS_ENABLED`); Handler reine, idempotente Funktionen. Fotos über `fileStorage()` (`local`/`s3`), Anzeige nur per signierter URL; Upload-Endpunkte nutzen `readPhotoUpload`. Mail nur über `server/mail.ts` (`log` oder Standard-SMTP per Env, [ADR 0020](adr/0020-mailversand-smtp.md)); Mail-Texte ohne Namen. Push an andere Personen nur aus Jobs.
- **Autorisierung:** Seiten/Server Actions beginnen mit `requireUser()` bzw. `requirePermission("…")` (`apps/web/src/server/session.ts`); Rechte zentral in `packages/auth/src/permissions.ts`; zusätzlich freischaltbar pro Rolle/Person nur `GRANTABLE_PERMISSIONS`, Policies dafür mit `permitted(...)` ([ADR 0031](adr/0031-konfigurierbare-rechte.md)). Service-Funktionen mit fremden Daten rufen selbst `authorize` auf (Regel: [docs/architecture.md](#rollenprüfung-regel), Test `server/roles.test.ts`).
- **Use-Case-Schicht:** Seiten, Actions und Route Handler unter `apps/web/src/app/**` sind nur Adapter: kein `withTenant`, kein `writeAudit` (Strukturtest `app/use-case-layer.test.ts`). Datenzugriff in Service-Funktionen `(db, ctx, input)` unter `server/` oder `modules/<modul>/`, die selbst `authorize` aufrufen.
- **Navigation:** Jede Seite mit Seitenrahmen setzt `back={{ href, label }}` am `Page` (Ziel im Text, Strukturtest `app/navigation.test.ts`). Ohne Recht `NoAccess` statt Fehler. Büro landet direkt in Listen (`entryFor` in der Modul-Registry).
