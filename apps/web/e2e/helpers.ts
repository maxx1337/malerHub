import { execFileSync } from "node:child_process";
import { IMPORT_KEY_RE } from "@malerhub/shared/import-key";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { pnpmCommand } from "../../../scripts/pnpm-command";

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
  await expect(page.getByText("Hallo")).toBeVisible();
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
  runPnpm(["--silent", "--filter", "@malerhub/db", "exec", "node", "-e", script, statement], {
    ...process.env,
    MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
  });
}
