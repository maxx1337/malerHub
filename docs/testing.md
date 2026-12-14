# Testing

| Art | Werkzeug | Befehl | Datenbank |
|---|---|---|---|
| Unit/Integration | Vitest | `pnpm test` | PGlite im Speicher, frisch pro Testdatei |
| DB gegen echtes Postgres | Vitest | `TEST_DATABASE_URL=postgres://… pnpm test:pg` | eigene DB pro Testdatei, wird danach gelöscht |
| E2E | Playwright (Android-Viewport „Pixel 7“) | `pnpm e2e` | PGlite-Socket-Server (`.pgdata-e2e`) |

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

## Anmeldung testen

- `packages/auth/test/*.test.ts`: Einladungen (Hash, 24 h, einmalig, gesperrte Person), Better-Auth-Endpunkte über `auth.handler(new Request(…))`, Sitzung → `TenantContext`. `createTestDatabase()` liefert dafür `t.auth` (Rolle `auth_service`).
- `packages/db/test/auth.rls.test.ts`: RLS/Grants der Anmelde-Tabellen.
- `packages/auth/test/entra.test.ts`: Microsoft-Anmeldung gegen einen lokalen Schein-Identitätsanbieter (`node:http`, mit `jose` signierte ID-Tokens, JWKS) – echter Ablauf mit State-Cookie, Nonce, Aussteller/Zielgruppe, Zuordnung nur im Betrieb. Kein Zugriff auf Microsoft.
- E2E `apps/web/e2e/auth.spec.ts`: kompletter Ablauf mit virtuellem Passkey (Chrome DevTools `WebAuthn.addVirtualAuthenticator`); Einladungslink über `pnpm auth:invite`. Basis-URL ist `localhost` (WebAuthn akzeptiert keine IP-Adressen).

## PWA testen

- Vitest (`apps/web/src/**/*.test.ts`): Outbox mit `fake-indexeddb` und gemocktem `fetch` (Wiederholung, 401/409/4xx, Idempotency-Key), Push-Prüfung und -Versand (gemocktes `web-push`).
- RLS: `packages/db/test/push-subscriptions.rls.test.ts`.
- E2E `apps/web/e2e/pwa.spec.ts`: Manifest/Icons/`sw.js`, Offline-Seite und Hinweis (`context.setOffline`), Kamera mit simuliertem Testbild (Chromium `--use-fake-device-for-media-stream`, in `playwright.config.ts`), Angebot „Benachrichtigungen einschalten“ (VAPID-Schlüssel werden pro Lauf erzeugt; E2E nutzt `channel: "chromium"`, weil die Headless-Shell Benachrichtigungen immer als blockiert meldet). Echte Zustellung von Push ist im Headless-Browser nicht testbar → manuell auf Android/iPhone prüfen.
- Login-Helfer für E2E: `e2e/helpers.ts` (`signInWithInvite`).

## Seed

Zwei Mandanten (`a`, `b`), alle Rollen, feste UUIDs (`SEED`). Nur erfundene Daten.

## E2E lokal

Playwright installiert Browser über `pnpm --filter @malerhub/web exec playwright install chromium`. Ist ein Chromium schon vorhanden: `PLAYWRIGHT_CHROMIUM_PATH=/pfad/zu/chrome pnpm e2e`.

## Jobs (pg-boss, ab Strang 4)

Job-Handler als reine Funktionen schreiben und in Vitest direkt aufrufen. Queue-Betrieb nur gegen echtes Postgres testen.
