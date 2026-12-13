import { execFileSync } from "node:child_process";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";

const dbPort = Number(process.env.E2E_DB_PORT ?? 54330);

/** Einladungslink über das Betreiber-Skript erzeugen (wie beim ersten Admin eines Betriebs). */
function operatorInvite(email: string, baseURL: string): string {
  const out = execFileSync(
    "pnpm",
    ["--silent", "--filter", "@malerhub/auth", "invite", "--tenant", "muster-maler", "--email", email],
    {
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres`,
        APP_URL: baseURL,
      },
    },
  );
  const link = out.toString().trim().split("\n").pop() ?? "";
  expect(link).toMatch(/\/einladung#[A-Za-z0-9_-]{43}$/);
  return link;
}

/** Virtueller Passkey-Speicher (wie Fingerabdruck am Handy, bestätigt automatisch). */
async function addVirtualAuthenticator(context: BrowserContext, page: Page) {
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

test("Büro: Einladung → Passkey → Team → Mitarbeiter einladen → ab- und wieder anmelden", async ({
  page,
  context,
  baseURL,
}) => {
  await addVirtualAuthenticator(context, page);
  const link = operatorInvite("aoffice@example.test", baseURL ?? "");

  await page.goto(link);
  await expect(page.getByText("Hallo")).toContainText("Bea Büro");
  // Token wird sofort aus der Adresszeile entfernt.
  await expect(page).toHaveURL(/\/einladung$/);
  await expect(page.getByText("Fingerabdruck, Gesicht oder Displaysperre")).toBeVisible();
  await page.getByRole("button", { name: "Zugang einrichten" }).click();
  await expect(page.getByText("Fertig!")).toBeVisible();
  await expect(page.getByText("Zum Startbildschirm hinzufügen")).toBeVisible();

  await page.getByRole("link", { name: "Zur App" }).click();
  await expect(page.getByText("Hallo")).toContainText("Bea Büro");

  await page.getByRole("link", { name: "Team und Einladungen" }).click();
  const worker = page.getByRole("listitem").filter({ hasText: "Willi Werker" });
  await expect(worker).toContainText("noch kein Zugang");
  // Büro darf keine Admins einladen: keine Schaltfläche beim Admin.
  await expect(page.getByRole("listitem").filter({ hasText: "Alex Admin" }).getByRole("button")).toHaveCount(
    0,
  );
  await worker.getByRole("button", { name: "Einladungslink erstellen" }).click();
  await expect(worker.getByRole("img", { name: "QR-Code mit dem Einladungslink" })).toBeVisible();
  await expect(worker.getByRole("link", { name: "Per WhatsApp senden" })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/\?text=/,
  );
  const workerLink = await worker.getByTestId("invite-url").inputValue();
  expect(workerLink).toMatch(/\/einladung#[A-Za-z0-9_-]{43}$/);

  await page.goto("/");
  await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(page).toHaveURL(/\/anmelden$/);
  await page.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Hallo")).toContainText("Bea Büro");

  // Der Büro-Link ist verbraucht.
  await page.goto(link);
  await expect(page.getByText("ungültig oder abgelaufen")).toBeVisible();

  // Mitarbeiter richtet sich auf seinem eigenen Handy ein (neuer Browser-Kontext).
  const workerContext = await page
    .context()
    .browser()
    ?.newContext({ ...test.info().project.use, baseURL });
  if (!workerContext) throw new Error("Kein Browser");
  const workerPage = await workerContext.newPage();
  await addVirtualAuthenticator(workerContext, workerPage);
  await workerPage.goto(workerLink);
  await expect(workerPage.getByText("Hallo")).toContainText("Willi Werker");
  await workerPage.getByRole("button", { name: "Zugang einrichten" }).click();
  await workerPage.getByRole("link", { name: "Zur App" }).click();
  await expect(workerPage.getByText("Hallo")).toContainText("Willi Werker");
  // Baustelle sieht keine Team-Verwaltung.
  await expect(workerPage.getByRole("link", { name: "Team und Einladungen" })).toHaveCount(0);
  await workerPage.goto("/team");
  await expect(workerPage.getByText("keine Berechtigung")).toBeVisible();
  await workerContext.close();
});
