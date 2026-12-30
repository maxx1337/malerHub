# Testing

| Art | Werkzeug | Befehl | Datenbank |
|---|---|---|---|
| Unit/Integration | Vitest | `pnpm test` | PGlite im Speicher, frisch pro Testdatei |
| DB gegen echtes Postgres | Vitest | `TEST_DATABASE_URL=postgres://… pnpm test:pg` | eigene DB pro Testdatei, wird danach gelöscht |
| E2E | Playwright, Projekte `android` („Pixel 7“, Chromium) und `iphone` („iPhone 15“, WebKit) | `pnpm e2e` (ein Projekt: `pnpm e2e --project=iphone`) | PGlite-Socket-Server im Speicher (`memory://`), jeder Lauf beginnt leer, migriert und geseedet |
| Server | Bash mit Docker und virtuellen Maschinen | `server/test-host.sh`, `server/test.sh`, `server/test-encrypt.sh` ([server.md](server.md#test)) | eigene Instanzen, nie auf einem echten Server |
| E2E im Android-Emulator | Playwright `_android`, echtes Chrome | nur CI, nachts (`.github/workflows/android-emulator.yml`) | wie E2E |

## DB-Tests schreiben

```ts
import { createTestDatabase, seedContext, SEED, type TestDatabase } from "@malerhub/db/testing";

let t: TestDatabase;
beforeAll(async () => { t = await createTestDatabase(); }); // Migrationen + Seed
afterAll(async () => { await t.close(); });

it("Worker sieht nur sich selbst", async () => {
  const rows = await t.app.withTenant(seedContext("aWorker1"), (tx) => tx.select().from(users));
  expect(rows.map((r) => r.id)).toEqual([SEED.users.aWorker1.id]);
});
```

- `t.app` = App-Sicht (nur `withTenant`, RLS aktiv). `t.owner` = Owner-Sicht ohne RLS-Kontext, nur für Vorbereitung/Prüfung.
- `queryRows(t.owner, sql\`…\`)` für rohes SQL treiberunabhängig.
- `expectDbError(promise, /row-level security/)` prüft Datenbankfehler inkl. der von Drizzle verpackten Ursache.

## Pflicht-RLS-Tests pro Tabelle

1. Mandant A sieht keine Zeilen von Mandant B (lesen, ändern, löschen).
2. Einfügen in fremden Mandanten scheitert (`row-level security`).
3. Worker sieht in persönlichen Tabellen nur eigene Zeilen.
4. Rollenbeschränkungen (wer darf schreiben/löschen).
5. Protokoll-Tabellen: UPDATE/DELETE scheitert (`permission denied`).

Der Strukturtest in `packages/db/test/rls.test.ts` schlägt fehl, wenn eine neue Tabelle kein `ENABLE`/`FORCE RLS` oder keine Policies hat.

## Strukturtests

Regeln, die Agenten sonst vergessen, prüft ein Test im Code statt nur ein Satz in AGENTS.md:

| Regel | Test |
|---|---|
| RLS auf jeder Tabelle | `packages/db/test/rls.test.ts` |
| Zurück-Weg auf jeder Seite | `apps/web/src/app/navigation.test.ts` |
| Skelett (`loading.tsx`) auf jeder Seite mit Rahmen | `apps/web/src/app/loading.test.ts` |
| Tabellen nur über `DataTable`, nicht sortierbare Spalte nur mit Grund | `apps/web/src/components/data-table.test.ts` |
| PDFs nur über `buildTableReport` | `apps/web/src/server/report-pdf.test.ts` |
| Keine Tailwind-Palettenfarben | `apps/web/src/design-tokens.test.ts` |
| Nur Base UI für Bedienmuster, nur über Unterpfade | `apps/web/src/ui-libraries.test.ts` |
| Kein `withTenant`/`writeAudit` unter `app/**` | `apps/web/src/app/use-case-layer.test.ts` |
| Rechte jeder Service-Funktion je Rolle | `apps/web/src/server/roles.test.ts` |
| Modulschalter in jeder Modul-Funktion | `apps/web/src/server/module-guard.test.ts` |
| `domain.ts` der Module ohne Servercode | `apps/web/src/modules/domain-imports.test.ts` |
| Deutsche Bezeichnung je Protokoll-Bereich | `apps/web/src/server/audit-entities.test.ts` |
| Seitenstufen nur `md:`/`xl:` | `apps/web/src/layout-stufen.test.ts` |
| Lokale Skripte lesen die `.env` | `scripts/local-env.test.ts` |
| GitHub-Actions nur mit fester Commit-SHA, Workflows nur mit Leserechten | `scripts/workflow-actions.test.ts` |
| E2E: Fixtures, Test-IP, Kamera-Grenze | `apps/web/src/e2e-structure.test.ts` |

## Anmeldung testen

- `packages/auth/test/*.test.ts`: Einladungen (Hash, 24 h, einmalig, gesperrte Person), Better-Auth-Endpunkte über `auth.handler(new Request(…))`, Sitzung → `TenantContext`. `createTestDatabase()` liefert dafür `t.auth` (Rolle `auth_service`).
- `packages/db/test/auth.rls.test.ts`: RLS/Grants der Anmelde-Tabellen.
- `packages/auth/test/entra.test.ts`: Microsoft-Anmeldung gegen einen lokalen Schein-Identitätsanbieter (`node:http`, mit `jose` signierte ID-Tokens, JWKS) – echter Ablauf mit State-Cookie, Nonce, Aussteller/Zielgruppe, Zuordnung nur im Betrieb. Kein Zugriff auf Microsoft.
- E2E `apps/web/e2e/auth.spec.ts`: kompletter Ablauf mit virtuellem Passkey (Chrome DevTools `WebAuthn.addVirtualAuthenticator`); Einladungslink über `pnpm auth:invite`. Basis-URL ist `localhost` (WebAuthn akzeptiert keine IP-Adressen).

## PWA testen

- Vitest (`apps/web/src/**/*.test.ts`): Outbox mit `fake-indexeddb` und gemocktem `fetch` (Wiederholung, 401/409/4xx, Idempotency-Key, Personenwechsel auf einem Gerät), Push-Prüfung und -Versand (gemocktes `web-push`).
- RLS: `packages/db/test/push-subscriptions.rls.test.ts`.
- E2E `apps/web/e2e/pwa.spec.ts`: Manifest/Icons/`sw.js`, Offline-Seite und Hinweis (`context.setOffline`), Kamera mit simuliertem Testbild (Chromium `--use-fake-device-for-media-stream`, in `playwright.config.ts`), Angebot „Benachrichtigungen einschalten“ (VAPID-Schlüssel werden pro Lauf erzeugt; E2E nutzt `channel: "chromium"`, weil die Headless-Shell Benachrichtigungen immer als blockiert meldet). Echte Zustellung von Push ist im Headless-Browser nicht testbar → manuell auf Android/iPhone prüfen, Protokoll: [geraetetests.md](geraetetests.md).
- E2E `apps/web/e2e/offline-erfassung.spec.ts` ([ADR 0026](adr/0026-offline-erfassung.md)): einmal online „Meldungen“ öffnen, App ohne Netz neu starten, Meldung erfassen, online → genau eine Meldung; Abmelden löscht die lokalen Daten. **Pflicht bei Änderungen an `sw.js` und der Erfassungsseite.** Unit-Tests der lokalen Daten: `src/modules/reports/offline-store.test.ts`.
- Login-Helfer für E2E: `e2e/helpers.ts` (`signInWithInvite`, `signIn` wählt je Browser). Provider-Skripte starten die Helfer über `scripts/pnpm-command.ts` (auch unter Windows).

## Simulierte Geräte und Emulator

| Projekt | Browser | Was läuft | Wo |
|---|---|---|---|
| `android` | Chromium, „Pixel 7“ | alle Specs außer `android-emulator.spec.ts` | jede CI (`ci.yml`), lokal |
| `iphone` | WebKit, „iPhone 15“ | `smoke`, `meldungen` (ohne Foto), `aushang-bilder` (ohne Kamera), `offline-erfassung`, `pwa` (ohne Kamera) | `ci-iphone.yml` auf macOS (WebKit unter Linux sendet keine `Secure`-Cookies an `http://localhost`): wöchentlich auf `main` und von Hand (auch auf einem Branch: Actions → CI iPhone → Run workflow); lokal unter Windows/macOS |
| `android-emulator` | Chrome im Android-Emulator (API 34, `google_apis`) | `android-emulator.spec.ts`: Kaltstart ohne Netz, Meldung erfassen, online genau einmal | nachts und von Hand (`android-emulator.yml`), nur mit `E2E_ANDROID_EMULATOR=1` |

- **Anmeldung ohne Passkey:** Virtuelle Passkeys (CDP `WebAuthn`) gibt es nur in Chromium. In WebKit und im Emulator legt `signInWithSession` (`e2e/helpers.ts`) eine Sitzung direkt in der DB an und setzt das signierte Cookie `__Secure-malerhub.session_token` (der E2E-Server läuft mit `next start`, also im Produktionsmodus; Geheimnis `E2E_AUTH_SECRET` aus `e2e/phones.ts`). Das ist reine Testvorbereitung, die App hat keinen solchen Zugang. Den Passkey-Ablauf selbst prüft nur `android` (`auth.spec.ts`, `operator.spec.ts`).
- **Kamera:** Das simulierte Testbild (`--use-fake-device-for-media-stream`) gibt es nur in Chromium. Tests mit Kamera tragen den Tag `@kamera` und laufen nicht im Projekt `iphone` (`grepInvert`).
- **Service Worker in WebKit:** Playwright-WebKit unterstützt Service Worker, Cache und IndexedDB; Offline-Seite und Kaltstart ohne Netz laufen deshalb auch im Projekt `iphone` (lokal unter Windows und in der CI auf macOS). Das ist WebKit, nicht Safari auf iOS: Speicherlöschung nach Tagen, Home-Bildschirm-Modus und Push bleiben Gerätetests.
- **Emulator:** `reactivecircus/android-emulator-runner` startet den Emulator, `adb reverse tcp:3100 tcp:3100` macht die App im Emulator unter `localhost` erreichbar. Playwright startet Chrome im Emulator neu (echter Kaltstart mit gleichem Profil). „Ohne Netz“ kommt aus der Netzwerk-Emulation von Chrome, denn ein Flugmodus würde den adb-Tunnel nicht trennen. Der Workflow läuft nicht bei Pull Requests: ein Fehler macht nur den nächtlichen Lauf rot. GitHub schaltet geplante Workflows nach 60 Tagen ohne Aktivität im Repo ab; dann unter „Actions“ wieder einschalten. Lokal nur mit Android-SDK und laufendem Emulator: `E2E_ANDROID_EMULATOR=1 pnpm e2e --project=android-emulator`.
- **Nur auf echten Geräten** ([geraetetests.md](geraetetests.md)): Push-Zustellung, Kamera-Erlaubnis, Installation auf Home-Bildschirm/Startbildschirm, App wegwischen und Handy-Neustart, Speicherverhalten von iOS über Tage, echter Flugmodus.

## Seed

Zwei Mandanten (`a`, `b`), alle Rollen, feste UUIDs (`SEED`). Nur erfundene Daten.

Demo-Daten (`packages/db/src/demo.ts`, `pnpm db:demo`, `pnpm dev --demo`) sind nur zum Durchklicken und Vorführen, nicht für Tests: Tests und E2E bauen weiter auf dem kleinen Seed auf. Die Demo nutzt UUIDs ab `…10000`, ist idempotent und teilt Kunden, Baustellen und Mitarbeitende mit der Mock-Quelle des Sync-Dienstes (`packages/shared/src/demo-data.ts`); `mapping.test.ts` prüft, dass beide gleich bleiben. Test: `packages/db/test/demo.test.ts`.

## E2E lokal

Playwright installiert Browser über `pnpm --filter @malerhub/web exec playwright install chromium webkit`. Ist ein Chromium schon vorhanden: `PLAYWRIGHT_CHROMIUM_PATH=/pfad/zu/chrome pnpm e2e` (gilt nur für das Projekt `android`). E2E über `pnpm e2e` starten (nicht `pnpm exec playwright`): Die Helfer rufen pnpm-Skripte auf und brauchen unter Windows den Aufruf über ein pnpm-Skript.

## E2E: Test-IP je Test (Rate-Limit)

Die Anmeldeschicht begrenzt z. B. `POST /invite/start` auf 10 Aufrufe je 5 Minuten und IP (aktiv, weil `next start` = Produktion). Alle E2E-Specs laufen seriell gegen einen Server; mit einer gemeinsamen IP reißt das Limit irgendwann. Darum:

- **Immer aus `./fixtures` importieren** (`test`, `expect`, Typen, `currentPhone`), nie aus `@playwright/test`. Jeder Test bekommt dort automatisch eine eigene Client-IP (`x-forwarded-for`, Bereich 198.18.0.0/15, abgeleitet aus Test-ID und Wiederholung) für `context`, `page` und `request`.
- **Weitere Kontexte nur über die Fixture `newContext(options)`** (z. B. zweites Handy), nie `browser.newContext`. Jeder bekommt eine eigene IP und wird am Testende geschlossen.
- Keine festen `x-forwarded-for`-Werte in Specs, das Limit wird nicht gelockert oder abgeschaltet. Strukturtest `apps/web/src/e2e-structure.test.ts` prüft alle drei Regeln; `e2e/rate-limit.spec.ts` beweist, dass das Limit weiter wirkt (11. Aufruf je IP: 429, anderer Kontext frei).

## E2E: simulierte Kamera

Die Kamera-Tests (`@kamera`, nur Projekt `android`) nutzen Chromiums simulierte Kamera (`--use-fake-device-for-media-stream`). Unter Windows verträgt sie keine Auflösung über Full HD: Fragt die App 4K an (`camera-capture.tsx`), liefert das Gerät ein 2x2-Bild und ist danach für den ganzen Browser weg (jede weitere Aufnahme: „Keine Kamera gefunden“, auch in späteren Tests). Darum begrenzt `e2e/fixtures.ts` den Auflösungswunsch per Init-Skript (`FAKE_CAMERA_LIMIT`) auf 1920x1080, für `context` und jeden Kontext aus `newContext`. Nicht entfernen; der Strukturtest `e2e-structure.test.ts` und der Test „Kamera: mehrere Aufnahmen hintereinander“ (`pwa.spec.ts`) sichern es ab. Die App selbst bleibt bei 4K.

Die Startseite fragt nach Benachrichtigungen, solange der Browser das nicht entschieden hat. Der Dialog würde fast jeden Test verdecken, darum meldet `e2e/fixtures.ts` (`NO_PUSH_QUESTION`) „nicht entschieden“ als blockiert. Tests für den Dialog erlauben Benachrichtigungen mit `grantPermissions(["notifications"])`.

## E2E: iPhone (WebKit) und Stolperfallen

- Das Projekt `iphone` ist der WebKit-Lauf (`devices["iPhone 15"]`); ein eigenes Projekt `webkit` gibt es nicht. Lokal unter Windows läuft der Windows-Port von WebKit, in CI WebKit auf macOS.
- **`route` und Service Worker:** Steuert der Service Worker die Seite, laufen ihre Anfragen in WebKit an `page.route`/`context.route` vorbei (je nach Tempo; lokal unter Windows meist). Tests, die Antworten per `route` ersetzen, aber nicht den Service Worker prüfen, setzen `test.use({ serviceWorkers: "block" })` (Beispiel: „Neue Version“ in `pwa.spec.ts`).
- **Gemeinsame DB beider Projekte:** `android` und `iphone` laufen nacheinander gegen dieselbe DB mit denselben Seed-Personen. Texte, nach denen ein Test sucht, enthalten die Lauf-Kennung (`${test.info().project.name} ${Date.now()}`), Namen von Bildern mit `exact: true`, sonst trifft der Test Daten des anderen Projekts.
- **Nach dem Senden:** Formular und `LiveRefresh` laden die Seite per `router.refresh` neu. Ein sofort folgendes `goto` kann WebKit unterbrechen („interrupted by another navigation“); erst auf das Ergebnis warten oder das `goto` mit `toPass` wiederholen.

## Jobs und Module

- Job-Handler sind reine Funktionen: in Vitest direkt aufrufen, mit `t.jobs` (Rolle `job_service`), In-Memory-Speicher, `createFakeMailer()` und einem Push-Fake; Zeit über `now` steuern. Idempotenz testen: zweimal (und parallel) laufen lassen, jede Benachrichtigung genau einmal.
- Web-Tests mit DB (`apps/web/src/**/*.test.ts`, Projekt `web`) nutzen `@malerhub/db/testing` (in Tests erlaubt) und laufen mit `pnpm test:pg` auch gegen echtes Postgres.
- Fotos: Test beweist, dass nach Bestätigung Datei **und** Zeile weg sind.
- E2E `unterweisung.spec.ts`: Thema mit Quiz, Rückfrage, Gespräch, Unterschrift, Nachweis; dazu ein selbst gebautes Lernpaket (`modules/training/test-package.ts`) mit Prüfung der Abschottung, und die Übernahme der Standardthemen. `templates.test.ts` prüft jeden Standardtext gegen die Grenzen des Editors. Nie Pakete der Berufsgenossenschaften ins Repo legen (Lizenz). Der Paket-Test läuft mit `deviceScaleFactor: 1`: Der abgeschottete Rahmen hat einen eigenen Prozess, dort teilt Chromiums Geräte-Emulation die Größe noch einmal durch die Pixeldichte und Tippen geht ins Leere.
- E2E `fuehrerschein.spec.ts`: ganzer Ablauf (Büro legt Fahrer an → Fahrer fotografiert, Rückseite offline → Büro prüft über signierte URL → Foto danach 404 → PDF).
