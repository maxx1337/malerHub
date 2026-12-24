import sharp from "sharp";
import { currentPhone, expect, type Page, test } from "./fixtures";
import { hydrated, signInWithSession } from "./helpers";

/** Erfundenes Testbild im Hochformat (über die EXIF-Drehung), mit Gerätenamen und GPS. */
const testImage = (background: string) =>
  sharp({ create: { width: 1600, height: 900, channels: 3, background } })
    .withMetadata({
      orientation: 6,
      exif: { IFD0: { Make: "Testgeraet" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 12/1" } },
    })
    .jpeg()
    .toBuffer();

const choose = async (page: Page, background: string) => {
  await page
    .getByLabel("Bild auswählen")
    .setInputFiles({ name: "IMG_1.jpg", mimeType: "image/jpeg", buffer: await testImage(background) });
  await expect(page.getByRole("img", { name: "Vorschau des neuen Bildes" })).toBeVisible();
};

test("Aushang mit Bild: ohne Netz anlegen, ansehen, vergrößern, ersetzen, entfernen", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const title = `Treffpunkt ${test.info().project.name} ${Date.now().toString(36)}`;
  const alt = "Lageplan mit Treffpunkt am Tor 2";

  const officeContext = await newContext({ ...currentPhone(), baseURL });
  const office = await officeContext.newPage();
  await signInWithSession(officeContext, office, "aoffice@example.test", base);
  await office.goto("/aushaenge/neu");
  await hydrated(office);
  await office.getByLabel("Überschrift").fill(title);
  await office.getByRole("textbox", { name: "Text", exact: true }).fill("Wir treffen uns **um 7 Uhr**.");

  // Kein Bild: verständliche Meldung, Eingaben bleiben. Gewähltes Bild lässt sich wieder entfernen.
  await office
    .getByLabel("Bild auswählen")
    .setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("kein Bild") });
  await expect(office.getByText("Dieses Bild kann nicht gelesen werden.")).toBeVisible();
  await choose(office, "#c33");
  await office.getByRole("button", { name: "Bild entfernen" }).click();
  await expect(office.getByLabel("Was ist auf dem Bild zu sehen?")).toHaveCount(0);
  await choose(office, "#4a7");
  await office.getByLabel("Was ist auf dem Bild zu sehen?").fill(alt);

  // Ohne Netz wartet der Aushang auf dem Gerät, danach erscheint er genau einmal.
  await officeContext.setOffline(true);
  await office.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(office.getByText("Der Aushang liegt auf diesem Gerät")).toBeVisible();
  await expect(office.getByText("1 Aushang wartet")).toBeVisible();
  await expect(office.getByText("Noch nicht veröffentlicht.")).toBeVisible();
  await expect(office.getByLabel("Überschrift")).toHaveValue(title);
  await officeContext.setOffline(false);
  await office.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(office).toHaveURL(/\/aushaenge$/, { timeout: 30_000 });
  await expect(office.getByRole("article", { name: title })).toHaveCount(1);

  // Baustelle: Vorschau unter dem Text, große Ansicht mit Tastatur schließen, Fokus kehrt zurück.
  const workerContext = await newContext({ ...currentPhone(), baseURL });
  const worker = await workerContext.newPage();
  await signInWithSession(workerContext, worker, "aworker1@example.test", base);
  await worker.goto("/aushaenge");
  await hydrated(worker);
  const article = worker.getByRole("article", { name: title });
  const thumb = article.getByRole("img", { name: alt });
  await expect
    .poll(() => thumb.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]))
    .toEqual([270, 480]);
  const open = article.getByRole("button", { name: `Bild vergrößern: ${alt}` });
  await open.click();
  const dialog = worker.getByRole("dialog", { name: title });
  const full = dialog.getByRole("img", { name: alt });
  await expect
    .poll(() => full.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]))
    .toEqual([900, 1600]);
  const oldUrl = (await full.getAttribute("src")) ?? "";
  expect(oldUrl).toMatch(/^\/api\/aushaenge\/fotos\/[0-9a-f-]{36}\?exp=\d+&sig=/);
  const stored = await (await workerContext.request.get(oldUrl)).body();
  for (const text of ["Exif", "Testgeraet"]) expect(stored.includes(text)).toBe(false);
  await worker.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByRole("button", { name: "Schließen" }).click();
  await expect(dialog).toBeHidden();
  const cached = await worker.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const req of await (await caches.open(name)).keys()) urls.push(req.url);
    return urls.filter((url) => url.includes("/api/"));
  });
  expect(cached).toEqual([]);

  // Ladefehler: Text bleibt lesbar, das Bild lässt sich neu laden. Ohne Service Worker, sonst laufen
  // Bilder an `route` vorbei.
  const plainContext = await newContext({ ...currentPhone(), baseURL, serviceWorkers: "block" });
  const plain = await plainContext.newPage();
  await signInWithSession(plainContext, plain, "aworker2@example.test", base);
  await plain.route("**/api/aushaenge/fotos/**", (route) => route.abort());
  await plain.goto("/aushaenge");
  const broken = plain.getByRole("article", { name: title });
  await expect(broken.getByText("Das Bild konnte nicht geladen werden.")).toBeVisible();
  await expect(broken.locator("strong")).toHaveText("um 7 Uhr");
  await plain.unroute("**/api/aushaenge/fotos/**");
  await broken.getByRole("button", { name: "Bild neu laden" }).click();
  await expect
    .poll(() => broken.getByRole("img", { name: alt }).evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(270);

  // Büro: Bearbeitung mit neuem Bild abbrechen ändert nichts, nur Text ändern behält das Bild.
  const edit = office.getByRole("link", { name: `Bearbeiten: ${title}` });
  await edit.click();
  await expect(office.getByRole("img", { name: alt })).toBeVisible();
  await choose(office, "#33c");
  await office.goto("/aushaenge");
  await hydrated(office);
  await edit.click();
  await office.getByRole("textbox", { name: "Text", exact: true }).fill("Wir treffen uns um 8 Uhr.");
  await office.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(office.getByRole("article", { name: title })).toContainText("um 8 Uhr");
  expect((await workerContext.request.get(oldUrl)).status()).toBe(200);

  // Ersetzen: Der alte Link ist sofort ungültig.
  await edit.click();
  await choose(office, "#33c");
  await office.getByLabel("Was ist auf dem Bild zu sehen?").fill("Neuer Lageplan");
  await office.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(office).toHaveURL(/\/aushaenge$/, { timeout: 30_000 });
  await expect(
    office.getByRole("article", { name: title }).getByRole("img", { name: "Neuer Lageplan" }),
  ).toBeVisible();
  expect((await workerContext.request.get(oldUrl)).status()).toBe(404);

  // Entfernen.
  await edit.click();
  await office.getByRole("button", { name: "Bild entfernen" }).click();
  await office.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(office).toHaveURL(/\/aushaenge$/);
  await expect(office.getByRole("article", { name: title })).toBeVisible();
  await expect(office.getByRole("article", { name: title }).getByRole("img")).toHaveCount(0);
});

test("Aushang: Bild mit der Kamera aufnehmen", { tag: "@kamera" }, async ({ newContext, baseURL }) => {
  const base = baseURL ?? "";
  const title = `Kamera ${Date.now().toString(36)}`;
  const context = await newContext({ ...currentPhone(), baseURL });
  await context.grantPermissions(["camera"]);
  const page = await context.newPage();
  await signInWithSession(context, page, "aoffice@example.test", base);
  await page.goto("/aushaenge/neu");
  await hydrated(page);
  await page.getByLabel("Überschrift").fill(title);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Neue Lagerordnung");
  await page.getByRole("button", { name: "Bild hinzufügen" }).click();
  await page.getByRole("button", { name: "Kamera öffnen" }).click();
  await page.getByRole("button", { name: "Foto aufnehmen" }).click();
  await page.getByRole("button", { name: "Bild verwenden" }).click();
  await page.getByLabel("Was ist auf dem Bild zu sehen?").fill("Regal im Lager");
  await page.getByRole("button", { name: "Aushang veröffentlichen" }).click();
  await expect(page).toHaveURL(/\/aushaenge$/, { timeout: 30_000 });
  await expect(
    page.getByRole("article", { name: title }).getByRole("img", { name: "Regal im Lager" }),
  ).toBeVisible();
});
