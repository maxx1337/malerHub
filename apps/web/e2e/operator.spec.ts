import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers";

const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);

/** Betreiber per Kommandozeile anlegen (wie in Produktion), Einladungslink zurück. */
function newOperator(operatorUrl: string): string {
  const out = execFileSync(
    "pnpm",
    ["--silent", "--filter", "@malerhub/auth", "operator", "--new", "E2E Betreiber"],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
        OPERATOR_URL: operatorUrl,
      },
    },
  );
  const link = out.toString().trim().split("\n").pop() ?? "";
  expect(link).toMatch(/\/betreiber\/einladung#[A-Za-z0-9_-]{43}$/);
  return link;
}

test("Betreiber-Oberfläche nur auf eigenem Host; App-Seiten dort nicht", async ({ page, baseURL }) => {
  const operatorUrl = (baseURL ?? "").replace("//localhost", "//betreiber.localhost");
  expect((await page.request.get("/betreiber")).status()).toBe(404);
  expect((await page.request.post("/api/betreiber/auth/invite/start", { data: {} })).status()).toBe(404);
  // Node löst *.localhost nicht auf: Host-Header setzen (der Browser unten nutzt den echten Namen).
  const operatorHost = { host: new URL(operatorUrl).host };
  expect((await page.request.get("/team", { headers: operatorHost })).status()).toBe(404);
  expect((await page.request.get("/api/health", { headers: operatorHost })).status()).toBe(404);
  await page.goto(`${operatorUrl}/`);
  await expect(page).toHaveURL(/\/betreiber\/anmelden$/);
});

test("Betreiber: Einladung → Passkey → Betrieb anlegen → Modul, Schlüssel, Admin → ab-/anmelden", async ({
  page,
  context,
  baseURL,
}) => {
  const operatorUrl = (baseURL ?? "").replace("//localhost", "//betreiber.localhost");
  await addVirtualAuthenticator(context, page);
  await page.goto(newOperator(operatorUrl));
  await expect(page.getByText("Hallo")).toContainText("E2E Betreiber");
  await expect(page).toHaveURL(/\/betreiber\/einladung$/);
  await page.getByRole("button", { name: "Passkey einrichten" }).click();
  await page.getByRole("link", { name: "Zu den Betrieben" }).click();
  await expect(page.getByRole("heading", { name: "Betriebe" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Muster Malerbetrieb/ })).toBeVisible();

  const slug = `e2e-${randomBytes(3).toString("hex")}`;
  await page.getByLabel("Name").fill("E2E Testbetrieb");
  await page.getByLabel("Kürzel").fill(slug);
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(page).toHaveURL(new RegExp(`/betreiber/betriebe/${slug}$`));
  await expect(page.getByRole("heading", { name: "E2E Testbetrieb" })).toBeVisible();

  await page.getByLabel("Führerscheinkontrolle").check();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Gespeichert.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Führerscheinkontrolle")).toBeChecked();

  await page.getByLabel("Bezeichnung").fill("Büro-Server");
  await page.getByRole("button", { name: "Schlüssel erstellen" }).click();
  await expect(page.locator("[data-secret]")).toHaveText(/^mh_imp_[A-Za-z0-9_-]{43}$/);

  await page.getByLabel("Name", { exact: true }).last().fill("Erika Admin");
  await page.getByRole("button", { name: "Admin anlegen und einladen" }).click();
  const admins = page.locator("section").filter({ hasText: "Admins des Betriebs" });
  await expect(admins.locator("[data-secret]")).toHaveText(
    /^http:\/\/localhost:\d+\/einladung#[A-Za-z0-9_-]{43}$/,
  );
  await expect(page.getByRole("listitem").filter({ hasText: "Erika Admin" })).toContainText(
    "noch nicht eingelöst",
  );

  await page.goto(`${operatorUrl}/betreiber`);
  await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(page).toHaveURL(/\/betreiber\/anmelden$/);
  await page.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(page.getByRole("heading", { name: "Betriebe" })).toBeVisible();
  await expect(page.getByRole("link", { name: /E2E Testbetrieb/ })).toBeVisible();
});
