import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { join } from "node:path";
import { IMPORT_KEY_RE } from "@malerhub/shared/import-key";
import { pnpmCommand } from "../../../scripts/pnpm-command";
import { type BrowserContext, expect, type Page } from "./fixtures";
import { E2E_AUTH_SECRET } from "./phones";

const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);

/** pnpm starten, auch unter Windows (dort ist `pnpm` eine `.cmd`-Datei). */
export function runPnpm(args: string[], env: NodeJS.ProcessEnv): Buffer {
  const cmd = pnpmCommand(args);
  return execFileSync(cmd.command, cmd.args, { env, shell: cmd.shell });
}

/** Einladungslink über das Betreiber-Skript erzeugen (wie beim ersten Admin eines Betriebs). */
export function operatorInvite(email: string, baseURL: string): string {
  const out = runPnpm(
    ["--silent", "--filter", "@malerhub/auth", "invite", "--tenant", "muster-maler", "--email", email],
    {
      ...process.env,
      MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
      APP_URL: baseURL,
    },
  );
  const link = out.toString().trim().split("\n").pop() ?? "";
  expect(link).toMatch(/\/einladung#[A-Za-z0-9_-]{43}$/);
  return link;
}

/** Virtueller Passkey-Speicher (wie Fingerabdruck am Handy, bestätigt automatisch). */
export async function addVirtualAuthenticator(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Person per Einladungslink und virtuellem Passkey anmelden (nur erfundene Seed-Personen). */
export async function signInWithInvite(context: BrowserContext, page: Page, email: string, baseURL: string) {
  await addVirtualAuthenticator(context, page);
  await page.goto(operatorInvite(email, baseURL));
  await page.getByRole("button", { name: "Zugang einrichten" }).click();
  await page.getByRole("link", { name: "Zur App" }).click();
  await expect(page.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
}

/**
 * Anmeldung für Browser ohne virtuellen Passkey (WebKit, Chrome im Android-Emulator): Sitzung wie nach
 * einer Passkey-Anmeldung direkt in der DB anlegen und als signiertes Cookie setzen (Format von
 * Better Auth: `<token>.<HMAC-SHA256, Base64>`). Nur im Test, die App selbst hat keinen solchen Zugang.
 */
export async function signInWithSession(context: BrowserContext, page: Page, email: string, baseURL: string) {
  // Nur erfundene Seed-Adressen (auch Schutz vor SQL im String).
  expect(email).toMatch(/^[a-z0-9]+@example\.test$/);
  const token = randomBytes(24).toString("base64url");
  // Eine Zeile: ohne pnpm-Skript läuft ownerSql unter Windows über die Shell.
  ownerSql(
    `insert into sessions (user_id, token, expires_at) select id, '${token}', now() + interval '1 day' ` +
      `from users where lower(email) = '${email}' and status = 'active'`,
  );
  const signature = createHmac("sha256", E2E_AUTH_SECRET).update(token).digest("base64");
  // Chrome im Android-Emulator lehnt ein `__Secure-`-Cookie mit http-`url` ab („Invalid cookie fields“),
  // mit `domain`/`path` gilt es als von https gesetzt. WebKit sendet es nur mit `url`.
  const webkit = context.browser()?.browserType().name() === "webkit";
  const target = webkit ? { url: baseURL } : { domain: new URL(baseURL).hostname, path: "/" };
  await context.addCookies([
    {
      // Der E2E-Server läuft im Produktionsmodus (`next start`): Cookie mit `__Secure-`-Präfix.
      name: "__Secure-malerhub.session_token",
      value: encodeURIComponent(`${token}.${signature}`),
      ...target,
      // Dauerhaft wie nach echter Anmeldung (übersteht auch einen Neustart des Browsers).
      expires: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    },
  ]);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
}

/** Anmelden: in Chromium echt per Passkey, sonst über eine Test-Sitzung (`signInWithSession`). */
export async function signIn(context: BrowserContext, page: Page, email: string, baseURL: string) {
  if (context.browser()?.browserType().name() === "chromium") {
    await signInWithInvite(context, page, email, baseURL);
  } else {
    await signInWithSession(context, page, email, baseURL);
  }
}

/**
 * Warten, bis React die Seite übernommen hat. Direkt nach `goto` gehen Tippen und Eingaben sonst ins
 * Leere (vor allem WebKit, rund 0,4 s nach dem Laden).
 */
export async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const controls = [
      ...document.querySelectorAll(
        "main a, main button, main input:not([type=hidden]), main select, main summary",
      ),
    ];
    return (
      controls.length > 0 && controls.every((e) => Object.keys(e).some((k) => k.startsWith("__reactProps")))
    );
  });
}

/**
 * „Mehr“ unter 1024 px öffnen. Vor der Hydrierung geht ein Tipp ins Leere, daher bei Bedarf wiederholen.
 */
export async function openMore(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Mehr" });
  await expect(async () => {
    if (!(await sheet.isVisible())) {
      await page
        .getByRole("navigation", { name: "Hauptnavigation" })
        .getByRole("button", { name: "Mehr" })
        .click({ timeout: 2_000 });
    }
    await expect(sheet).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return sheet;
}

/** Warten, bis die Daten für die Erfassung ohne Netz auf dem Gerät liegen (Seite im Service Worker, IndexedDB). */
export async function waitForOfflineData(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => page.evaluate(async () => Boolean(await caches.match("/meldungen/neu"))), { timeout: 30_000 })
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const req = indexedDB.open("malerhub-offline");
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains("snapshots")) return resolve(false);
              const get = db.transaction("snapshots").objectStore("snapshots").get("reports");
              get.onsuccess = () => resolve(get.result !== undefined);
              get.onerror = () => resolve(false);
            };
            req.onerror = () => resolve(false);
          }),
      ),
    )
    .toBe(true);
}

/** API-Schlüssel über das Betreiber-Skript erzeugen (wie bei der Einrichtung eines Betriebs). */
export function operatorImportKey(): string {
  const out = runPnpm(
    ["--silent", "--filter", "@malerhub/db", "import-key", "--tenant", "muster-maler", "--create", "E2E"],
    { ...process.env, MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres` },
  );
  const key = out.toString().trim().split("\n").pop() ?? "";
  expect(key).toMatch(IMPORT_KEY_RE);
  return key;
}

/** SQL als Owner (nur für Testvorbereitung, die in Produktion ein Mensch/DNS erledigt). */
export function ownerSql(statement: string): void {
  const script =
    "const sql = require('postgres')(process.env.MIGRATION_DATABASE_URL, { max: 1, onnotice: () => {} });" +
    "sql.unsafe(process.argv[1]).then(() => sql.end(), (e) => { console.error(e.message); process.exit(1); });";
  // Node direkt im Paket `packages/db` (dort liegt `postgres`), ohne Shell: Anführungszeichen, Leerzeichen
  // und Umlaute im Statement bleiben unter Windows heil (über `pnpm` mit Shell würde das Argument zerlegt).
  execFileSync(process.execPath, ["-e", script, statement], {
    cwd: join(process.cwd(), "..", "..", "packages", "db"),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
    },
  });
}

/** Startseite der angemeldeten Person: Überschrift „Heute“, der Name steht unter „Mehr“. */
export async function expectSignedIn(page: Page, name: string) {
  await expect(page.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
  const sheet = await openMore(page);
  await expect(sheet).toContainText(`Angemeldet als ${name}`);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
}

/**
 * Meldung in der Büro-Liste öffnen und das Detail liefern: am Handy eigener Bildschirm, ab 800 px neben
 * der Liste. Vor der Hydrierung ist die Zeile ein gewöhnlicher Link, der Klick geht nicht verloren.
 */
export async function openReport(page: Page, text: string) {
  await page
    .getByRole("list", { name: /Meldungen$/ })
    .getByRole("link")
    .filter({ hasText: text })
    .click();
  const detail = reportDetail(page, text);
  await expect(detail).toBeVisible();
  return detail;
}

/** Geöffnetes Detail mit diesem Meldungstext. */
export const reportDetail = (page: Page, text: string) =>
  page.getByRole("region", { name: "Gewählte Meldung" }).getByRole("article").filter({ hasText: text });
