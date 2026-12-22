# MalerHub

Regeln für alle, die hier entwickeln – Menschen und KI-Agenten ([AGENTS.md](https://agents.md)-Format; Claude Code liest sie über `CLAUDE.md`).

Mobile Web-App (PWA) für Handwerksbetriebe: Büro und Baustelle. Erster Pilot ist ein Malerbetrieb (~20 Mitarbeitende); später Lizenzierung an weitere Betriebe.
**Mandantenfähig von Anfang an** (ein Tenant pro Betrieb). Keine betriebsspezifische Logik im Code – das gehört in Konfiguration/Daten, nie ins Repo.

Details: [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md), [docs/operations.md](docs/operations.md), [docs/backup.md](docs/backup.md), [docs/privacy.md](docs/privacy.md), [docs/testing.md](docs/testing.md), [docs/design.md](docs/design.md), [docs/qualitaet.md](docs/qualitaet.md), [docs/offline-und-dateien.md](docs/offline-und-dateien.md), [docs/winworker-sync.md](docs/winworker-sync.md), [docs/geraetetests.md](docs/geraetetests.md), offene Aufgaben in [docs/aufgaben.md](docs/aufgaben.md), Ablauf mit Agenten in [docs/arbeitsablauf.md](docs/arbeitsablauf.md), Entscheidungen in [docs/adr/](docs/adr/README.md).

## Nicht verhandelbar

- **DSGVO:** Produktion in Deutschland (Hetzner). Datensparsamkeit, Löschfristen, Rollen-/Rechtekonzept. **Keine Personendaten in Logs.**
- **Keine Leistungs-/Verhaltenskontrolle:** keine Auswertungen pro Person, keine Bewegungsprofile. Standort nur wenn zwingend, nur letzter Ort (Lager/Baustelle), kurz aufbewahrt, Zugriffe protokolliert.
- **WinWorker:** nur **lesend** über separaten Sync-Dienst. Niemals in die WinWorker-DB schreiben.
- **Riffado/OpenPlaud (AGPL):** nur Architektur-Vorbild, **kein Code übernehmen**.
- **Keine echten Kundendaten** in Dev, Tests, CI oder Fremddiensten – nur generierte Seed-Daten.
- **App-Sprache Deutsch**, einfache Sprache, große Touch-Ziele. Baustelle: Android; Geschäftsführung: iPhone.
- **Vorher den Menschen fragen bei:** Schema-Änderungen mit Datenverlust, neuen externen Diensten mit Kosten, allem zu Standort-/Personendaten, Änderungen an RLS-Grundprinzipien, Abweichungen vom Stack.

## Stack

- Next.js 16 (App Router) + TypeScript 6 strict · Tailwind 4 (mobile first) · Base UI für Bedienmuster, shadcn/ui-Registry als Vorlage ([ADR 0030](docs/adr/0030-base-ui-und-shadcn.md)) · `lucide-react` · `pdf-lib`
- PostgreSQL + Drizzle ORM (versionierte SQL-Migrationen)
- Better Auth: Passkey + Einladungslink (QR/WhatsApp), kein Passwort ([ADR 0014](docs/adr/0014-anmeldung.md)); optional Microsoft/Entra pro Betrieb ([ADR 0015](docs/adr/0015-entra-pro-betrieb.md))
- Hetzner Object Storage (S3, signierte URLs) · pg-boss · Web Push (VAPID) · Service Worker + Dexie (Outbox)
- PGlite für Dev/Tests (kein Docker) · Vitest · Playwright · Biome
- Produktion: Docker Compose auf Hetzner, Caddy · Später: H5P, pgvector
- **Bewusst nicht:** Supabase ([ADR 0002](docs/adr/0002-kein-supabase.md))

## Architektur

- Monorepo (pnpm): `apps/web`, `packages/db`, `packages/auth`, `packages/shared`, `packages/sync-winworker`.
- Hybrid: App + Daten in der Cloud; im Büro nur Sync-Dienst (nur ausgehend, API-Key pro Tenant → Import-API → Staging-Tabellen).
- Rollen: `admin`, `office`, `management`, `worker` (eine pro Person).
- Audit-Log für Ansehen/Ändern sensibler Daten (`writeAudit`, nur IDs, keine Inhalte).
- **Mandantentrennung doppelt:** App-Autorisierung **und** Postgres-RLS. Jede Tabelle: `tenant_id`, `ENABLE`+`FORCE RLS`, Policies via `pgPolicy`. Ausnahmen ohne `tenant_id` nur für globale Tabellen ohne Mandantendaten (`roles`, `verifications` – letztere nur für `auth_service`; Betreiber-Konten `operators`, `operator_sessions`, `operator_passkeys` nur für `auth_service`/`operator_service`). App nutzt Rolle `app_user` (kein Superuser/BYPASSRLS).
- **DB-Zugriff in der App nur so:** `db().withTenant({ tenantId, userId, role }, (tx) => …)` (setzt `SET LOCAL ROLE app_user` + `app.tenant_id`/`app.user_id`/`app.role`). Roher Zugriff ist in `apps/*` per Biome verboten. Ausnahme Anmeldeschicht: Better Auth nutzt Rolle `auth_service` über `@malerhub/db/auth` (nur `apps/web/src/server/db.ts`). Ausnahme Import-API: Rolle `import_service` über `@malerhub/db/import` (nur `server/db.ts`, dort `importDb()`). Ausnahme Hintergrund-Jobs: Rolle `job_service` (immer pro Mandant) und `job_queue` (pg-boss) über `@malerhub/db/jobs` (nur `server/db.ts`, dort `jobsDb()`/`newJobQueue()`). Ausnahme Betreiber-Oberfläche: Rolle `operator_service` über `@malerhub/db/operator` (nur `server/db.ts`, dort `operatorDb()`; Seiten unter `/betreiber` beginnen mit `requireOperator()`, nur auf dem Host von `OPERATOR_URL`, [ADR 0021](docs/adr/0021-betreiber-oberflaeche.md)).
- **Eigene Adressen ([ADR 0022](docs/adr/0022-eigene-domains.md)):** Better Auth nur über `authForHost()` (`server/auth.ts`, eine Instanz je bestätigter Domain, Passkeys pro Domain). Links an Personen eines Betriebs mit `tenantAppUrl()`, nie direkt `APP_URL`.
- **PWA ([ADR 0017](docs/adr/0017-pwa-offline-push.md)):** Service Worker `apps/web/public/sw.js` cacht nur statische Dateien (nie Seiten/Daten; einzige Ausnahme die Erfassungsseite `/meldungen/neu` ohne Serverdaten, [ADR 0026](docs/adr/0026-offline-erfassung.md); bei Änderung `VERSION` erhöhen und den E2E-Test `offline-erfassung.spec.ts` laufen lassen). **CSP:** Nonce pro Anfrage im Proxy (`src/proxy.ts`, `lib/csp.ts`), daher werden alle Seiten dynamisch gerendert (`connection()` im Root-Layout); kein `force-static`, kein `'unsafe-inline'` für Skripte. Führerscheinfotos nur über `CameraCapture` (Live-Aufnahme, keine Galerie); andere Fotos (z. B. Meldungen) dürfen auch aus Galerie oder Kamera-App kommen, werden aber immer auf dem Handy neu erzeugt (ohne EXIF/GPS). Alle Fotos über `enqueueUpload` (Outbox); Upload-Endpunkte prüfen `checkOutboxRequest`. Push-Texte ohne Personendaten. Offline nur neu erfassen, nicht bearbeiten; Offline-Bearbeitung erst nach ADR mit Konfliktregeln ([docs/offline-und-dateien.md](docs/offline-und-dateien.md)).
- **Module & Jobs ([ADR 0019](docs/adr/0019-hintergrund-jobs.md)):** Registry `apps/web/src/modules/registry.ts`, Aktivierung pro Betrieb in `tenants.settings.modules`, Seiten prüfen `requireModule()`. pg-boss läuft im Next-Prozess (`JOBS_ENABLED`); Handler reine, idempotente Funktionen. Fotos über `fileStorage()` (`local`/`s3`), Anzeige nur per signierter URL; Upload-Endpunkte nutzen `readPhotoUpload`. Mail nur über `server/mail.ts` (`log` oder Standard-SMTP per Env, [ADR 0020](docs/adr/0020-mailversand-smtp.md)); Mail-Texte ohne Namen. Push an andere Personen nur aus Jobs.
- **Autorisierung:** Seiten/Server Actions beginnen mit `requireUser()` bzw. `requirePermission("…")` (`apps/web/src/server/session.ts`); Rechte zentral in `packages/auth/src/permissions.ts`; zusätzlich freischaltbar pro Rolle/Person nur `GRANTABLE_PERMISSIONS`, Policies dafür mit `permitted(...)` ([ADR 0031](docs/adr/0031-konfigurierbare-rechte.md)). Service-Funktionen mit fremden Daten rufen selbst `authorize` auf (Regel: [docs/architecture.md](docs/architecture.md#rollenprüfung-regel), Test `server/roles.test.ts`).
- **Use-Case-Schicht:** Seiten, Actions und Route Handler unter `apps/web/src/app/**` sind nur Adapter: kein `withTenant`, kein `writeAudit` (Strukturtest `app/use-case-layer.test.ts`). Datenzugriff in Service-Funktionen `(db, ctx, input)` unter `server/` oder `modules/<modul>/`, die selbst `authorize` aufrufen.
- **Navigation:** Jede Seite mit Seitenrahmen setzt `back={{ href, label }}` am `Page` (Ziel im Text, Strukturtest `app/navigation.test.ts`). Ohne Recht `NoAccess` statt Fehler. Büro landet direkt in Listen (`entryFor` in der Modul-Registry).

## Qualitätsstandard (gilt ungefragt)

Aufgaben sagen, was gebraucht wird, nicht wie gut. Für jedes Element, das du baust oder anfasst: Muster bestimmen (Tabelle, Formular, Bericht/PDF, Suche, Dialog, Upload, …), den Standard etablierter Design-Systeme für Geschäftsanwendungen abrufen (Carbon, Fiori, Fluent 2, Polaris, GOV.UK; WCAG 2.2 AA), mit den Projektregeln abgleichen, Grundumfang mitbauen, Größeres vorschlagen. Erst vorhandene Bausteine (`DataTable`, `PageSkeleton` in `loading.tsx`, `buildTableReport`, `EmptyState`, `Notice`), dann installierte Bibliotheken, dann selbst bauen. Musterabgleich im PR-Text. Details und Bausteine: [docs/qualitaet.md](docs/qualitaet.md).

## Befehle

| Zweck | Befehl |
|---|---|
| Setup | `pnpm install` (Node ≥ 22, pnpm 10) |
| Dev (PGlite + Next.js, Port 3000, DB 54329) | `pnpm dev` (`--demo`: Demo-Daten, `--sync`: WinWorker-Sync mit Mock + Jobs) |
| Nur DB-Server (PGlite, `./.pgdata`) | `pnpm db:dev` |
| Tests Unit/Integration (PGlite) | `pnpm test` |
| Einzelne Tests (während der Arbeit) | `pnpm test <pfad> -t "<Testname>"` |
| DB-Tests gegen echtes Postgres | `TEST_DATABASE_URL=postgres://… pnpm test:pg` |
| E2E (Android-Viewport) | `pnpm e2e` |
| Lint / Format-Fix | `pnpm lint` / `pnpm lint:fix` |
| Typecheck | `pnpm typecheck` |
| Migration erzeugen | `pnpm db:generate` (Custom: `pnpm --filter @malerhub/db exec drizzle-kit generate --custom --name=x`) |
| Migration anwenden | `MIGRATION_DATABASE_URL=… pnpm db:migrate` |
| Seed (nie in Produktion) | `MIGRATION_DATABASE_URL=… pnpm db:seed` |
| Demo-Daten zum Durchklicken (nie in Produktion, Seed bleibt für Tests) | `pnpm db:demo` (bei laufendem `pnpm dev`) |
| Build | `pnpm build` |
| Einladungslink (Betreiber, z. B. erster Admin) | `MIGRATION_DATABASE_URL=… APP_URL=… pnpm auth:invite --tenant <slug> --email <mail>` bzw. `--new-admin "Name"` |
| VAPID-Schlüssel für Web Push (optional) | `pnpm --filter @malerhub/web exec web-push generate-vapid-keys` |
| Import-API-Schlüssel (Betreiber) | `MIGRATION_DATABASE_URL=… pnpm db:import-key --tenant <slug> --create "Büro"` (`--list`, `--revoke <präfix>`) |
| Modul für Betrieb ein-/ausschalten | `MIGRATION_DATABASE_URL=… pnpm db:module --tenant <slug> --enable license-check` (`--disable <id>`, `--list`) |
| Microsoft-Anmeldung für Betrieb einrichten | `ENTRA_CLIENT_SECRET=… MIGRATION_DATABASE_URL=… pnpm auth:entra --tenant <slug> --directory-id <uuid> --client-id <id>` (`--disable` schaltet ab) |
| Betreiber-Konto (Betreiber-Oberfläche) | `MIGRATION_DATABASE_URL=… OPERATOR_URL=… pnpm auth:operator --new "Name"` (`--invite <id>`, `--disable <id>`, `--list`) |
| WinWorker-Sync (Mock, nichts senden) | `pnpm --filter @malerhub/sync-winworker start --dry-run` |
| WinWorker-Sync (Mock) gegen laufendes `pnpm dev` | `pnpm dev:sync` (`--watch` alle 5 min) |
| Infra-Smoke-Test (Docker: Stack, Backup, Restore) | `infra/test/smoke.sh` |
| Deployment (auf dem Server) | `infra/scripts/deploy.sh` – siehe docs/operations.md |

Lokale Konfiguration: nur die `.env` im Hauptordner (Kopie von `.env.example`). `pnpm dev` und die Skripte in `packages/auth`/`packages/db` lesen sie (Werte aus der Shell haben Vorrang), dann entfallen die `MIGRATION_DATABASE_URL=…`-Präfixe oben. Keine `apps/web/.env.local` (`pnpm dev` warnt). Produktion: `infra/.env`, `infra/app.env`; Sync-Dienst: `packages/sync-winworker/.env`.
Lokale DB zurücksetzen: `.pgdata/` löschen, `pnpm dev` migriert und seedet neu.
Lokal anmelden: bei laufendem `pnpm dev` z. B. `pnpm auth:invite --tenant muster-maler --email aoffice@example.test`, Link im Browser öffnen (Passkey per Chrome-DevTools → WebAuthn simulierbar).

## Konventionen

- **Ordner:** Schema `packages/db/src/schema/<tabelle>.ts`; Migrationen `packages/db/migrations`; DB-Tests `packages/db/test/*.test.ts`; App-Servercode `apps/web/src/server`; Module `apps/web/src/modules/<modul>`; E2E `apps/web/e2e`.
- **Benennung:** Tabellen/Spalten `snake_case` (Plural-Tabellen), TS `camelCase`, Dateien `kebab-case`. UI-Texte und Kommentare Deutsch; Code-Bezeichner Englisch.
- **Neues Modul:** Skill `neues-modul`. **Schema-Änderung:** Skill `db-migration`.
- **RLS-Policies:** Bausteine aus `packages/db/src/schema/_rls.ts` (`appUser`, `currentTenantId`, `currentUserId`, `roleIn`). `FORCE RLS` + `GRANT`s per Custom-Migration. Tests mit `createTestDatabase()` / `seedContext()` (siehe docs/testing.md).
- **Tests:** Jedes neue oder geänderte Verhalten bekommt einen Test, der ohne die Änderung fehlschlägt; ein Bugfix beginnt mit dem Test, der den Fehler zeigt. Während der Arbeit gezielt testen, vor dem PR alles (DoD). Tests nie abschwächen, überspringen (`.skip`/`.only`) oder löschen, um grün zu werden.
- **Harte Regeln technisch absichern:** Anweisungen hier sind für Agenten kein Zwang. Neue Pflichtregeln wenn möglich zusätzlich per Biome, Strukturtest oder CI prüfen (Vorbild: roher DB-Zugriff, `rls.test.ts`).
- **Env:** neue Variablen in `packages/shared/src/env.ts` **und** `.env.example`. Neue lokale Skripte in `packages/auth`/`packages/db` mit `tsx --env-file-if-exists=../../.env` (Strukturtest `scripts/local-env.test.ts`).
- **Commits:** klein, eine Sache, Präfix nach Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `ci:`), Beschreibung Deutsch. Arbeit per PR, nicht direkt auf `main`.

## Arbeitsweise für KI-Agenten

### Stil

- Antworten kurz und knapp.
- Keine Emojis in Commits, Issues, PR-Kommentaren oder Code.
- Keine Füllsätze, kein aufgesetzt fröhlicher Ton.
- Gedankenstriche (– oder —) sparsam, besonders in UI-Texten. Lieber Punkt, Komma, Doppelpunkt, Klammer oder ein kürzerer Satz, außer der Strich ist klar die beste Wahl.

### Codequalität

- Kein `any`, außer es geht wirklich nicht anders.
- Typen externer APIs in `node_modules` nachschlagen statt raten.
- **Keine Inline-Imports:** kein `await import("./foo")`, kein `import("pkg").Type` in Typpositionen. Immer Top-Level-Imports.
- **Typfehler durch veraltete Abhängigkeiten** nie durch Entfernen oder Zurückbauen von Code lösen, sondern die Abhängigkeit aktualisieren.
- **Vorher fragen**, bevor Funktionalität oder Code entfernt wird, der absichtlich wirkt.
- **Internen Code frei umbauen**, ohne Rückwärtskompatibilität, außer es ist ausdrücklich gewünscht. Interne APIs sind kein Vertrag. Vertrag ist nur die Deploy-Oberfläche, und die ist unantastbar (Änderung nur nach Rückfrage, mit Übergangsweg):
  - Import-API-Vertrag v1 (`packages/shared/src/winworker-import.ts`, `/api/import/winworker/v1`): der Sync-Dienst im Büro wird nicht gleichzeitig mit der App aktualisiert.
  - Bereits angewendete Migrationen: nie ändern, nur neue anlegen.
  - Env-Variablen, Betreiber-Befehle (Tabelle oben) und `infra/`.
  - Von außen genutzte Adressen und Zustände: Einladungslinks, Passkey-Domains, Push-Abos, Pfad und Cache-Verhalten von `sw.js`, Outbox-Format in Dexie.

### Werkzeuge (verbindlich)

- **Dateien nie mit `sed`/`cat` lesen**, auch keine Ausschnitte. Immer das Read-Werkzeug (für Ausschnitte `offset` + `limit`).
- **Jede Datei, die geändert wird, vorher vollständig lesen.**

## Definition of Done

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` grün (E2E, wenn UI/Flows betroffen)
- [ ] Musterabgleich im PR ([docs/qualitaet.md](docs/qualitaet.md)): Standard des Musters umgesetzt oder Weglassen begründet, Bausteine genutzt
- [ ] Neue/geänderte Tabelle: RLS-Policies **und** RLS-Test (Tenant A ≠ B, Worker nur Eigenes)
- [ ] `pnpm db:generate` erzeugt keine weitere Migration
- [ ] Keine Secrets (auch nicht in Chat, PR-Texten, Test-Ausgaben), keine echten Daten, keine Personendaten in Logs
- [ ] AGENTS.md, docs/, Skills und CHANGELOG aktualisiert, falls sich etwas geändert hat

## Skills (`.claude/skills/<name>/SKILL.md`)

Schritt-für-Schritt-Anleitungen; andere Agents als Claude Code lesen die Datei direkt.

| Skill | Wann |
|---|---|
| `neues-modul` | neues Fachmodul / Feature-Bereich anlegen |
| `db-migration` | jede Schema-/Migrations-/Policy-Änderung |
| `release-check` | vor Release/Deployment |
| `codex-imagegen` | Bilder über Codex CLI und deren eingebautes ImageGen erzeugen oder bearbeiten |
| `ui-feinschliff` | UI-Abnahme: Design-Vertrag, alle Zustände, Zählskript, gerenderte Prüfung (412/390 px, Desktop), Kritik im getrennten Kontext |
| `frontend-design` (Anthropic) | UI gestalten (Rahmen: einfache Sprache, große Touch-Ziele, Deutsch) |
| `ui-ux-pro-max` (nextlevelbuilder) | Farben, Schriften, Stile, UX-Regeln nachschlagen (lokale Datenbank) |
| `web-design-guidelines` (Vercel) | UI-Code gegen Web Interface Guidelines prüfen (Barrierefreiheit, UX) |
| `vercel-composition-patterns` (Vercel) | Komponenten-APIs: Compound Components statt Boolean-Props, React 19 |
| `react-best-practices` (Vercel) | React/Next.js-Code schreiben oder prüfen (Performance) |
| `webapp-testing` (Anthropic) | laufende App ad hoc im Browser prüfen; Tests im Repo bleiben Playwright/TypeScript |
| `gdpr-dsgvo-expert` (borghei) | Datenschutz-Prüfung: Code-Scan auf Personendaten, DSFA-Entwurf (Projektregeln und docs/privacy.md gehen vor) |

Herkunft/Lizenzen: `.claude/skills/SOURCES.md`. Projektregeln gehen öffentlichen Skills vor.

## Code-Navigation (LSP + CodeGraph)

Für Agenten: Symbole erst über diese Werkzeuge suchen, dann gezielt lesen – statt breitem `grep`/Dateien-Durchblättern.

- **LSP (TypeScript):** Plugin `typescript-lsp@claude-plugins-official` (in `.claude/settings.json` aktiviert). Nutzen für Definition, Referenzen, Typen/Hover und Diagnosen nach Änderungen. Braucht `typescript-language-server` im `PATH`: lokal einmalig `npm i -g typescript-language-server typescript`.
- **CodeGraph:** lokaler Code-Graph als MCP-Server (`.mcp.json`, `@colbymchenry/codegraph`, Version gepinnt, Telemetrie aus). Werkzeuge `codegraph_explore` u. a. für „wer ruft X auf“, Aufrufketten, Auswirkungen einer Änderung, Routen. CLI-Alternative (z. B. für Subagents): `npx @colbymchenry/codegraph@1.6.7 explore "<Frage>"`, `… callers <Symbol>`. Index liegt in `.codegraph/` (gitignored, hält sich per Datei-Watcher aktuell); erstmalig `npx @colbymchenry/codegraph@1.6.7 init -y`.
- **Cloud-Sessions:** `.claude/hooks/session-start.sh` installiert den LSP-Server und baut den Index automatisch (nur bei `CLAUDE_CODE_REMOTE=true`).
- Der Index enthält nur Code aus dem Repo – nie echte Daten indizieren oder `.codegraph/` committen.
