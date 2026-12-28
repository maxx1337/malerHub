import sharp from "sharp";
import { expect, test } from "./fixtures";
import { hydrated, signInWithSession } from "./helpers";

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#0b5c7a" } })
    .png()
    .toBuffer();

const file = (name: string, buffer: Buffer) => ({ name, mimeType: "image/png", buffer });

test("Betrieb: Name, Symbol und Logo speichern, sichtbar in App und Manifest, zurücksetzen", async ({
  page,
  context,
  baseURL,
  request,
}) => {
  await signInWithSession(context, page, "aadmin@example.test", baseURL ?? "");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/verwaltung/betrieb");

  await page.getByLabel("Anzeigename").fill("Farbkiebitz Malerbetrieb");
  await page.getByLabel("Kurzname").fill("Farbkiebitz");
  await page.getByLabel("Telefon").fill("030 23125 418");

  await page.getByRole("button", { name: "Symbol hochladen" }).click();
  await page.getByTestId("icon-file").setInputFiles(file("klein.png", await png(200, 200)));
  await expect(page.getByRole("dialog")).toContainText("zu klein");
  await page.getByTestId("icon-file").setInputFiles(file("symbol.png", await png(600, 600)));
  await page.getByRole("button", { name: "Symbol übernehmen" }).click();
  await page.getByRole("button", { name: "Breites Logo hochladen" }).click();
  await page.getByTestId("logo-file").setInputFiles(file("logo.png", await png(1200, 300)));

  await expect(page.getByText("Sie haben ungespeicherte Änderungen.")).toBeVisible();
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();

  const sidebar = page.getByRole("complementary");
  await expect(sidebar.getByRole("img", { name: "Farbkiebitz Malerbetrieb" })).toBeVisible();
  await expect(page).toHaveTitle("Erscheinungsbild – Farbkiebitz Malerbetrieb");

  // Manifest und Symbol sind ohne Anmeldung abrufbar (Chrome holt sie ohne Cookies).
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href ?? "")).json();
  expect(manifest).toMatchObject({ id: "/", short_name: "Farbkiebitz" });
  const icon = await request.get(manifest.icons[0].src);
  expect(icon.status()).toBe(200);
  expect(icon.headers()["content-type"]).toBe("image/png");

  await page.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
  await expect(sidebar.getByText("MalerHub")).toBeVisible();
  await expect(page.getByLabel("Telefon")).toHaveValue("030 23125 418");
  expect((await request.get(manifest.icons[0].src)).status()).toBe(404);
});

test("Betrieb: ohne Recht kein Zugriff, Speichern abgewiesen", async ({ page, context, baseURL }) => {
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  await page.goto("/verwaltung/betrieb");
  await expect(page.getByRole("heading", { name: "Erscheinungsbild", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Anzeigename")).toHaveCount(0);
  const response = await page.request.post("/api/betrieb", {
    headers: { origin: baseURL ?? "" },
    multipart: { displayName: "x", shortName: "x", iconBackground: "#ffffff" },
  });
  expect(response.status()).toBe(403);
});

test("Akzentfarbe: je Betrieb, lesbar in Hell und Dunkel, einzeln zurücksetzbar", async ({
  newContext,
  baseURL,
}) => {
  const open = async (email: string) => {
    const context = await newContext({ baseURL, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await signInWithSession(context, page, email, baseURL ?? "");
    return page;
  };
  const accent = (page: Awaited<ReturnType<typeof open>>) =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  const save = async (page: Awaited<ReturnType<typeof open>>, value: string) => {
    await page.goto("/verwaltung/betrieb");
    await hydrated(page);
    await page.getByLabel("Farbwert").fill(value);
    await page.getByRole("button", { name: "Änderungen speichern" }).click();
  };

  const a = await open("aadmin@example.test");
  const b = await open("badmin@example.test");
  const name = "Farbkiebitz";
  await a.goto("/verwaltung/betrieb");
  await hydrated(a);
  await a.getByLabel("Anzeigename").fill(name);
  await a.getByLabel("Farbwert").fill("blau");
  await a.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(a.getByLabel("Farbwert")).toBeFocused();
  await expect(a.getByLabel("Farbwert")).toHaveAccessibleDescription(/6 Zeichen/);

  // Gelb ist auf Weiß nicht lesbar: hell wird abgedunkelt, dunkel bleibt der Ton.
  await a.getByLabel("Farbwert").fill("#FFD500");
  await expect(a.getByTestId("accent-dark")).toHaveText("#ffd500");
  const light = (await a.getByTestId("accent-light").textContent()) ?? "";
  expect(light).not.toBe("#ffd500");
  await a.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(a.getByText("Änderungen gespeichert.")).toBeVisible();
  await expect.poll(() => accent(a)).toBe(light);

  // Betrieb B bleibt beim Standard und bekommt dann eine eigene Farbe.
  expect(await accent(b)).toBe("#a13e25");
  await save(b, "#0033cc");
  await expect(b.getByText("Änderungen gespeichert.")).toBeVisible();
  await expect.poll(() => accent(b)).toBe("#0033cc");

  // Neuladen und Moduswechsel; der grüne Status hängt nicht an der Farbe.
  await a.reload();
  expect(await accent(a)).toBe(light);
  await a.emulateMedia({ colorScheme: "dark" });
  expect(await accent(a)).toBe("#ffd500");
  expect(
    await a.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--state-ok").trim()),
  ).toBe("#8fe0aa");
  await a.emulateMedia({ colorScheme: "light" });

  // Nur die Farbe zurücksetzen: der Name bleibt.
  await hydrated(a);
  await a.getByRole("button", { name: "Standardfarbe" }).click();
  await a.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(a.getByText("Änderungen gespeichert.")).toBeVisible();
  await expect.poll(() => accent(a)).toBe("#a13e25");
  await expect(a.getByLabel("Anzeigename")).toHaveValue(name);

  // Aufräumen für andere Tests.
  for (const page of [a, b]) {
    await page.reload();
    await hydrated(page);
    await page.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
    await page.getByRole("button", { name: "Änderungen speichern" }).click();
    await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
  }
});
