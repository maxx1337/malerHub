import { randomBytes } from "node:crypto";
import { expect, test } from "./fixtures";
import { addVirtualAuthenticator, expectSignedIn, ownerSql, runPnpm } from "./helpers";

const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);

/** Betreiber per Kommandozeile anlegen (wie in Produktion), Einladungslink zurück. */
function newOperator(operatorUrl: string): string {
  const out = runPnpm(["--silent", "--filter", "@malerhub/auth", "operator", "--new", "E2E Betreiber"], {
    ...process.env,
    MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
    OPERATOR_URL: operatorUrl,
  });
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
  await page.getByRole("link", { name: "Zur Übersicht" }).click();
  await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();
  await page.getByRole("link", { name: "Betriebe", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Betriebe" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Muster Malerbetrieb/ })).toBeVisible();

  const slug = `e2e-${randomBytes(3).toString("hex")}`;
  await page.getByLabel("Name").fill("E2E Testbetrieb");
  await page.getByLabel("Kürzel").fill(slug);
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(page).toHaveURL(new RegExp(`/betreiber/tenants/${slug}$`));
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
  await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();
  await page.getByRole("link", { name: "Betriebe", exact: true }).click();
  await expect(page.getByRole("link", { name: /E2E Testbetrieb/ })).toBeVisible();
});

test("Betreiber-Übersicht: Jobs, Zeitpläne, Sync und System ohne Inhalte", async ({
  page,
  context,
  baseURL,
}) => {
  const operatorUrl = (baseURL ?? "").replace("//localhost", "//betreiber.localhost");
  await addVirtualAuthenticator(context, page);
  await page.goto(newOperator(operatorUrl));
  await page.getByRole("button", { name: "Passkey einrichten" }).click();
  await page.getByRole("link", { name: "Zur Übersicht" }).click();

  // E2E läuft im Produktionsmodus: Jobs an, Mail nur Protokoll, kein Alarm-Webhook.
  await expect(page.getByRole("heading", { name: "Jobs nach Warteschlange" })).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Mailversand: nur Protokoll, keine Zustellung" }),
  ).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "WinWorker-Übernahme" })).toBeVisible();

  await page.getByRole("link", { name: "Jobs und Zeitpläne", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Jobs und Zeitpläne" })).toBeVisible();
  const reports = page.getByRole("listitem").filter({ hasText: "reports-tick" });
  await expect(reports).toContainText("alle 15 Min.");
  await reports.getByRole("button", { name: "reports-tick ausführen" }).click();
  await expect(reports.getByRole("status")).toHaveText("Angestoßen. Der Lauf startet in wenigen Sekunden.");

  await page.getByRole("link", { name: "Sync-Läufe", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sync-Läufe" })).toBeVisible();

  await page.getByRole("link", { name: "System", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Prüfungen" })).toBeVisible();
  await expect(page.getByText(/erreichbar, \d+ ms/)).toBeVisible();

  // Kein seitliches Scrollen, auch nicht am Handy und bei 1024 px neben der Seitenleiste.
  for (const path of ["/betreiber", "/betreiber/system"]) {
    for (const width of [390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${operatorUrl}${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `${path} bei ${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

test("Eigene Adresse: eintragen, bestätigen, Einladung und Passkey auf der Domain des Betriebs", async ({
  page,
  context,
  baseURL,
}) => {
  const operatorUrl = (baseURL ?? "").replace("//localhost", "//betreiber.localhost");
  const port = new URL(baseURL ?? "").port;
  // *.localhost löst der Browser auf; frühere Läufe (bleibende E2E-DB) aufräumen.
  ownerSql("delete from tenant_domains where hostname = 'kunde.localhost'");
  await addVirtualAuthenticator(context, page);
  await page.goto(newOperator(operatorUrl));
  await page.getByRole("button", { name: "Passkey einrichten" }).click();
  await page.getByRole("link", { name: "Zur Übersicht" }).click();
  await page.getByRole("link", { name: "Betriebe", exact: true }).click();
  const slug = `e2e-${randomBytes(3).toString("hex")}`;
  await page.getByLabel("Name").fill("E2E Domainbetrieb");
  await page.getByLabel("Kürzel").fill(slug);
  await page.getByRole("button", { name: "Betrieb anlegen" }).click();
  await expect(page.getByRole("heading", { name: "E2E Domainbetrieb" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).last().fill("Dora Admin");
  await page.getByRole("button", { name: "Admin anlegen und einladen" }).click();
  await expect(page.locator("[data-secret]")).toBeVisible();

  await page.getByPlaceholder("app.betrieb.de").fill("https://Kunde.localhost");
  await page.getByRole("button", { name: "Adresse eintragen" }).click();
  await expect(page.getByText("Bitte nur den Namen eintragen")).toBeVisible();
  await page.getByPlaceholder("app.betrieb.de").fill("Kunde.localhost");
  await page.getByRole("button", { name: "Adresse eintragen" }).click();
  await expect(page.getByText("_malerhub-verify.kunde.localhost")).toBeVisible();
  expect((await page.request.get("/api/tls/ask?domain=kunde.localhost")).status()).toBe(404);

  // DNS-Prüfung gibt es im Test nicht: Bestätigung direkt setzen.
  ownerSql("update tenant_domains set verified_at = now() where hostname = 'kunde.localhost'");
  expect((await page.request.get("/api/tls/ask?domain=kunde.localhost")).status()).toBe(200);
  expect((await page.request.get("/api/tls/ask?domain=fremd.localhost")).status()).toBe(404);
  await page.reload();
  await expect(page.getByText(/kunde\.localhost · bestätigt/)).toBeVisible();

  await page.getByRole("button", { name: "Neuen Einladungslink erzeugen" }).click();
  const link = (await page.locator("[data-secret]").textContent()) ?? "";
  expect(link).toMatch(/^http:\/\/kunde\.localhost\/einladung#[A-Za-z0-9_-]{43}$/);

  // Lokal mit Port (in Produktion ohne): Passkey entsteht für kunde.localhost.
  await page.goto(link.replace("//kunde.localhost/", `//kunde.localhost:${port}/`));
  await page.getByRole("button", { name: "Zugang einrichten" }).click();
  await page.getByRole("link", { name: "Zur App" }).click();
  await expectSignedIn(page, "Dora Admin");

  // Sitzung gilt nur auf der eigenen Adresse.
  await page.goto(`${baseURL}/`);
  await expect(page).toHaveURL(/\/anmelden$/);
});
