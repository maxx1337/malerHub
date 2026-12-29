# MalerHub

Regeln für alle, die hier entwickeln – Menschen und KI-Agenten ([AGENTS.md](https://agents.md)-Format; Claude Code liest sie über `CLAUDE.md`).

Mobile Web-App (PWA) für Handwerksbetriebe: Büro und Baustelle. Erster Pilot ist ein Malerbetrieb (~20 Mitarbeitende); später Lizenzierung an weitere Betriebe.
**Mandantenfähig von Anfang an** (ein Tenant pro Betrieb). Keine betriebsspezifische Logik im Code – das gehört in Konfiguration/Daten, nie ins Repo.

Details: [docs/architecture.md](docs/architecture.md), [docs/datenbank.md](docs/datenbank.md), [docs/security.md](docs/security.md), [docs/operations.md](docs/operations.md), [docs/server-installation.md](docs/server-installation.md) und [docs/server.md](docs/server.md) (einfacher Server, in Erprobung), [docs/backup.md](docs/backup.md), [docs/privacy.md](docs/privacy.md), [docs/testing.md](docs/testing.md), [docs/design.md](docs/design.md), [docs/qualitaet.md](docs/qualitaet.md), [docs/offline-und-dateien.md](docs/offline-und-dateien.md), [docs/winworker-sync.md](docs/winworker-sync.md), [docs/geraetetests.md](docs/geraetetests.md), offene Aufgaben in [docs/aufgaben.md](docs/aufgaben.md), Ablauf mit Agenten in [docs/arbeitsablauf.md](docs/arbeitsablauf.md), Entscheidungen in [docs/adr/](docs/adr/README.md).

## Nicht verhandelbar

- **DSGVO:** Produktion in Deutschland, Hoster austauschbar (AV-Vertrag nötig). Datensparsamkeit, Löschfristen, Rollen-/Rechtekonzept. **Keine Personendaten in Logs.**
- **Keine Leistungs-/Verhaltenskontrolle:** keine Auswertungen pro Person, keine Bewegungsprofile. Einzige Ausnahme: Nachweis der Pflichtunterweisung, ohne Punkte und Versuche ([ADR 0035](docs/adr/0035-sicherheitsunterweisung.md)). Standort nur wenn zwingend, nur letzter Ort (Lager/Baustelle), kurz aufbewahrt, Zugriffe protokolliert.
- **WinWorker:** nur **lesend** über separaten Sync-Dienst. Niemals in die WinWorker-DB schreiben.
- **Riffado/OpenPlaud (AGPL):** nur Architektur-Vorbild, **kein Code übernehmen**.
- **Keine echten Kundendaten** in Dev, Staging, Tests, CI oder Fremddiensten – nur generierte Seed-Daten.
- **App-Sprache Deutsch**, einfache Sprache, große Touch-Ziele. Baustelle: Android; Geschäftsführung: iPhone.
- **Vorher den Menschen fragen bei:** Schema-Änderungen mit Datenverlust, neuen externen Diensten mit Kosten, allem zu Standort-/Personendaten, Änderungen an RLS-Grundprinzipien, Abweichungen vom Stack.

## Stack

- Next.js 16 (App Router) + TypeScript 6 strict · Tailwind 4 (mobile first) · Base UI für Bedienmuster, shadcn/ui-Registry als Vorlage ([ADR 0030](docs/adr/0030-base-ui-und-shadcn.md)) · `lucide-react` · `pdf-lib`
- PostgreSQL + Drizzle ORM (versionierte SQL-Migrationen)
- Better Auth: Passkey + Einladungslink (QR/WhatsApp), kein Passwort ([ADR 0014](docs/adr/0014-anmeldung.md)); optional Microsoft/Entra pro Betrieb ([ADR 0015](docs/adr/0015-entra-pro-betrieb.md))
- S3-kompatibler Object Storage (signierte URLs) · pg-boss · Web Push (VAPID) · Service Worker + Dexie (Outbox)
- PGlite für Dev/Tests (kein Docker) · Vitest · Playwright · Biome
- Produktion und Staging: unabhängige Instanzen mit Docker Compose, davor ein Caddy je Server ([ADR 0036](docs/adr/0036-staging-auf-einem-server.md)) · Später: pgvector
- **Bewusst nicht:** Supabase ([ADR 0002](docs/adr/0002-kein-supabase.md))

## Architektur

Kurzfassung. Die genauen Regeln stehen in [docs/architecture.md](docs/architecture.md#verbindliche-regeln-im-detail) und gelten genauso: den Abschnitt lesen, bevor du DB-Zugriff, Anmeldung, Rechte, PWA/Uploads, Jobs oder Mail anfasst.

- Monorepo (pnpm): `apps/web`, `packages/{db,auth,shared,sync-winworker}`. Im Büro läuft nur der Sync-Dienst (nur ausgehend, Import-API).
- Rollen: `admin`, `office`, `management`, `worker` (eine pro Person). Audit-Log für sensible Daten (`writeAudit`, nur IDs).
- **Mandantentrennung doppelt:** App-Autorisierung und RLS. Jede Tabelle: `tenant_id`, `ENABLE`+`FORCE RLS`, `pgPolicy`.
- **DB-Zugriff nur** über `db().withTenant(ctx, (tx) => …)`; Sonderrollen nur in `apps/web/src/server/db.ts`.
- **Autorisierung:** `requireUser()`/`requirePermission()`; Services mit fremden Daten rufen selbst `authorize` auf.
- **Use-Case-Schicht:** unter `app/**` nur Adapter, kein `withTenant`, kein `writeAudit`.
- **Adressen:** Better Auth nur über `authForHost()`, Links an Personen mit `tenantAppUrl()`.
- **PWA:** `sw.js` cacht nie Seiten oder Daten (Ausnahme `/meldungen/neu`); bei Änderung `VERSION` erhöhen. CSP mit Nonce. Fotos über `enqueueUpload`, ohne EXIF; Führerschein nur Live-Aufnahme. Lernpakete nur im abgeschotteten Rahmen (`/lernpaket`). Push- und Mail-Texte ohne Personendaten.
- **Module & Jobs:** Seiten prüfen `requireModule()`; Job-Handler idempotent; Push an andere nur aus Jobs.
- **Navigation:** `Page` mit `back`; ohne Recht `NoAccess`.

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
| WinWorker-Sync (Mock, nichts senden) | `pnpm --filter @malerhub/sync-winworker start --dry-run` |
| WinWorker-Sync (Mock) gegen laufendes `pnpm dev` | `pnpm dev:sync` (`--watch` alle 5 min) |

Provider-Befehle (Einladung, Import-Schlüssel, Module, Entra, Provider-Konto, VAPID, Smoke-Test, Deployment): [docs/operations.md](docs/operations.md#provider-befehle).

Lokale Konfiguration: nur die `.env` im Hauptordner (Kopie von `.env.example`). `pnpm dev` und die Skripte in `packages/auth`/`packages/db` lesen sie (Werte aus der Shell haben Vorrang), dann entfallen die `MIGRATION_DATABASE_URL=…`-Präfixe oben. Keine `apps/web/.env.local` (`pnpm dev` warnt). Produktion: `infra/.env`, `infra/app.env` (weitere Instanzen: eigener Klon mit `infra/.env`; Proxy: `infra/proxy/.env`); Sync-Dienst: `packages/sync-winworker/.env`.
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
  - Env-Variablen, [Provider-Befehle](docs/operations.md#provider-befehle) und `infra/`. `server/` ([ADR 0041](docs/adr/0041-instanz-je-compose-datei.md)) kommt dazu, sobald ein echter Server damit läuft.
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

Anleitungen; wann sie passen, steht in ihrer Beschreibung (andere Agents lesen die Datei direkt). Eigene: `neues-modul` (neues Modul), `db-migration` (Schema, Migration, Policy), `release-check` (vor Deployment), `ui-feinschliff` (UI-Abnahme), `codex-imagegen` (Bilder). Alle weiteren sind öffentliche Skills (Herkunft: `.claude/skills/SOURCES.md`); Projektregeln gehen vor, bei `gdpr-dsgvo-expert` auch docs/privacy.md. Tests im Repo bleiben Playwright/TypeScript, auch mit `webapp-testing`.

## Code-Navigation (LSP + CodeGraph)

Symbole zuerst per LSP (Definition, Referenzen, Diagnosen) oder CodeGraph (`codegraph_explore`; CLI: `npx @colbymchenry/codegraph@1.6.7 explore "<Frage>"`) suchen, dann gezielt lesen, statt breit zu greppen.
Cloud-Sessions richtet `.claude/hooks/session-start.sh` ein. Lokal einmalig: `npm i -g typescript-language-server typescript` und `npx @colbymchenry/codegraph@1.6.7 init -y`.
Nie echte Daten indizieren oder `.codegraph/` committen.
