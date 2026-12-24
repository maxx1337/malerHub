import sharp from "sharp";
import { expect, test } from "./fixtures";
import { signInWithSession } from "./helpers";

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
  await expect(page).toHaveTitle("Betrieb – Farbkiebitz Malerbetrieb");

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
  await expect(page.getByRole("heading", { name: "Betrieb", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Anzeigename")).toHaveCount(0);
  const response = await page.request.post("/api/betrieb", {
    headers: { origin: baseURL ?? "" },
    multipart: { displayName: "x", shortName: "x", iconBackground: "#ffffff" },
  });
  expect(response.status()).toBe(403);
});
