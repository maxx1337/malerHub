import { expect, test } from "./fixtures";
import { addVirtualAuthenticator, openMore, operatorInvite } from "./helpers";

test("Büro: Einladung → Passkey → Team → Mitarbeiter einladen → ab- und wieder anmelden", async ({
  page,
  context,
  newContext,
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
  await expect(page.getByText("Bitte die App auf Ihr Handy legen")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Schritt 2: .*App installieren/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Chrome-Menü/ })).toBeVisible();

  await page.getByRole("link", { name: "Zur App" }).click();
  await expect(page.getByText("Hallo")).toContainText("Bea Büro");

  await (await openMore(page)).getByRole("link", { name: "Team" }).click();
  const worker = page.getByRole("listitem").filter({ hasText: "Willi Werker" });
  await expect(worker).toContainText("Noch kein Zugang");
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
  await (await openMore(page)).getByRole("button", { name: "Abmelden" }).click();
  await expect(page).toHaveURL(/\/anmelden$/);
  await page.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Hallo")).toContainText("Bea Büro");

  // Der Büro-Link ist verbraucht.
  await page.goto(link);
  await expect(page.getByText("ungültig oder abgelaufen")).toBeVisible();

  // Mitarbeiter richtet sich auf seinem eigenen Handy ein (neuer Browser-Kontext).
  const workerContext = await newContext({ ...test.info().project.use, baseURL });
  const workerPage = await workerContext.newPage();
  await addVirtualAuthenticator(workerContext, workerPage);
  await workerPage.goto(workerLink);
  await expect(workerPage.getByText("Hallo")).toContainText("Willi Werker");
  await workerPage.getByRole("button", { name: "Zugang einrichten" }).click();
  await workerPage.getByRole("link", { name: "Zur App" }).click();
  await expect(workerPage.getByText("Hallo")).toContainText("Willi Werker");
  // Baustelle sieht keine Team-Verwaltung.
  await expect((await openMore(workerPage)).getByRole("link", { name: "Hilfe" })).toBeVisible();
  await expect(workerPage.getByRole("link", { name: "Team" })).toHaveCount(0);
  await workerPage.goto("/team");
  await expect(workerPage.getByText("keine Berechtigung")).toBeVisible();
  await workerContext.close();
});
