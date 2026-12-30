import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";
import { openMore, signInWithSession } from "./helpers";

test("Mein Konto: Darstellung wählen, eigene Daten sehen, andere Geräte abmelden", async ({
  newContext,
  baseURL,
}) => {
  const base = baseURL ?? "";
  // Zweites Gerät derselben Person.
  const otherContext = await newContext();
  const otherPage = await otherContext.newPage();
  await signInWithSession(otherContext, otherPage, "aworker2@example.test", base);

  const context = await newContext({ colorScheme: "light" });
  const page = await context.newPage();
  await signInWithSession(context, page, "aworker2@example.test", base);
  await (await openMore(page)).getByRole("link", { name: "Mein Konto" }).click();
  await expect(page).toHaveURL(/\/konto$/);
  await expect(page.getByRole("heading", { name: "Mein Konto" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Wanda Werkerin");

  // Darstellung: wirkt sofort und bleibt nach dem Neuladen.
  const html = page.locator("html");
  // Gespeichert per Server Action (POST), erst danach neu laden.
  const saved = () =>
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/konto"));
  await Promise.all([saved(), page.getByText("Dunkel", { exact: true }).click()]);
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  // Statusleiste fest dunkel statt je nach System.
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#171514");
  await expect(page.getByRole("radio", { name: "Dunkel" })).toBeChecked();
  await Promise.all([saved(), page.getByText("Wie das Gerät", { exact: true }).click()]);
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await page.reload();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);

  // Anmeldungen: dieses und das andere Gerät; andere abmelden.
  const sessions = page.getByRole("list", { name: "Anmeldungen" });
  await expect(sessions.getByRole("listitem").first()).toContainText("Dieses Gerät");
  await expect(sessions).toContainText("Anderes Gerät");
  await page.getByRole("button", { name: "Auf allen anderen Geräten abmelden" }).click();
  await expect(page.getByText(/andere Anmeldung(en)? beendet/)).toBeVisible();
  await page.reload();
  await expect(sessions.getByRole("listitem")).toHaveCount(1);

  // Benachrichtigungen je Thema: Baustelle sieht keine Büro-Themen; Abschalten bleibt gespeichert.
  await expect(page.getByRole("switch", { name: /Neue Meldungen von der Baustelle/ })).toHaveCount(0);
  const topic = page.getByRole("switch", { name: /Neue Aushänge/ });
  await expect(topic).toBeChecked();
  await Promise.all([saved(), topic.uncheck()]);
  await page.reload();
  await expect(topic).not.toBeChecked();
  await Promise.all([saved(), topic.check()]);
  await page.reload();
  await expect(topic).toBeChecked();

  // Ruhezeit: Standard 20 bis 6 Uhr; ändern bleibt gespeichert.
  await expect(page.getByLabel("Von")).toHaveValue("20:00");
  await expect(page.getByLabel("Bis")).toHaveValue("06:00");
  // Safari auf dem iPhone verbreitert native Zeitfelder über die Karte hinaus (WebKit-Fehler 301648, in
  // Playwright nicht nachstellbar): Die native Darstellung muss aus sein.
  await expect(page.getByLabel("Von")).toHaveCSS("appearance", "none");
  await page.getByLabel("Von").fill("21:30");
  await page.getByLabel("Auch am Wochenende ganztags").uncheck();
  await page.getByRole("button", { name: "Ruhezeit speichern" }).click();
  await expect(page.getByText("Gespeichert.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Von")).toHaveValue("21:30");
  await expect(page.getByLabel("Auch am Wochenende ganztags")).not.toBeChecked();

  // Meine Daten als Datei: nur eigene, ohne Namen im Dateinamen.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Meine Daten herunterladen" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("malerhub-meine-daten.json");
  const file = await download.path();
  const data = JSON.parse(await readFile(file, "utf8"));
  expect(data.person.name).toBe("Wanda Werkerin");
  expect(data.anmeldung.angemeldeteGeraete).toBe(1);

  // Das andere Gerät ist abgemeldet, dieses nicht.
  await otherPage.goto(`${base}/konto`);
  await expect(otherPage).toHaveURL(/\/anmelden/);
  await otherContext.close();
  await context.close();
});
