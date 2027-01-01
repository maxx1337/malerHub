import { TEST_PAGE, testPackage } from "../src/modules/training/test-package";
import { devices, expect, type NewContext, type Page, test } from "./fixtures";
import { hydrated, openMore, signInWithInvite } from "./helpers";

/**
 * Sicherheitsunterweisung auf dem Android-Viewport: Büro legt ein Thema an und weist es zu → Quiz mit
 * Erklärung nach Fehlern → Rückfrage → Gespräch → Unterschrift → Nachweis. Dazu ein eigenes
 * Mini-Lernpaket (SCORM), das abgeschottet läuft. Nur erfundene Seed-Personen.
 */
async function newPhone(
  newContext: NewContext,
  baseURL: string,
  email: string,
  device = devices["Pixel 7"],
): Promise<Page> {
  const context = await newContext({ ...device, baseURL });
  const page = await context.newPage();
  await signInWithInvite(context, page, email, baseURL);
  return page;
}

async function createTopic(office: Page, title: string) {
  await office.goto("/unterweisungen/themen/neu");
  await hydrated(office);
  await office.getByRole("textbox", { name: /^Thema/ }).fill(title);
  await office.getByRole("button", { name: "Thema anlegen" }).click();
  await expect(office.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await hydrated(office);
}

async function publish(office: Page) {
  await office.getByRole("button", { name: "Veröffentlichen", exact: true }).click();
  await office.getByRole("dialog").getByRole("button", { name: "Veröffentlichen" }).click();
  await expect(office.getByText("Noch niemandem zugewiesen.")).toBeVisible();
}

async function assignWilli(office: Page) {
  await office.getByRole("link", { name: "Personen zuweisen" }).click();
  await expect(office.getByRole("button", { name: "Zuweisen", exact: true })).toHaveAccessibleDescription(
    "Erst Personen auswählen.",
  );
  await office.getByRole("checkbox", { name: /Willi Werker/ }).check();
  await office.getByRole("button", { name: "1 Person zuweisen" }).click();
  await expect(office.getByText("1 Person zugewiesen.")).toBeVisible();
}

test("Unterweisung: Thema, Quiz, Rückfrage, Gespräch, Unterschrift, Nachweis", async ({
  newContext,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const office = await newPhone(newContext, base, "aoffice@example.test");
  const worker = await newPhone(newContext, base, "aworker1@example.test");
  const title = `Leitern ${Date.now().toString(36)}`;

  // 1. Büro: Thema mit einer Frage. Ohne Text lässt es sich nicht veröffentlichen, die Eingaben bleiben.
  await (await openMore(office)).getByRole("link", { name: "Unterweisungen" }).click();
  // Das Büro landet auf der Übersicht („Unterweisungen“ steht dort nur kurz im Ladegerüst).
  await expect(office.getByRole("heading", { name: "Übersicht", level: 1 })).toBeVisible();
  await createTopic(office, title);
  await office.getByRole("button", { name: "Frage hinzufügen" }).click();
  await office.getByLabel("Frage", { exact: true }).fill("Darf eine Leiter wackeln?");
  await office.getByRole("textbox", { name: "Frage 1, Antwort 1" }).fill("Ja");
  await office.getByRole("textbox", { name: "Frage 1, Antwort 2" }).fill("Nein");
  await office.getByRole("checkbox", { name: "Antwort 2 ist richtig" }).check();
  await office.getByLabel("Erklärung (optional)").fill("Eine wackelnde Leiter kippt.");
  await office.getByRole("button", { name: "Veröffentlichen", exact: true }).click();
  await office.getByRole("dialog").getByRole("button", { name: "Veröffentlichen" }).click();
  // Erst wenn der Dialog zu ist, gibt es „Veröffentlichen“ wieder nur einmal.
  await expect(office.getByRole("dialog")).toHaveCount(0);
  await expect(office.getByText(/Lerntext/).last()).toBeVisible();
  await expect(office.getByLabel("Frage", { exact: true })).toHaveValue("Darf eine Leiter wackeln?");
  await office.getByRole("textbox", { name: "Lerntext" }).fill("Leiter vor jeder Benutzung prüfen.");
  await publish(office);
  await assignWilli(office);

  // 2. Baustelle: nur Eigenes, falsche Antwort mit Erklärung, dann bestanden.
  await worker.goto("/unterweisungen");
  await expect(worker.getByRole("navigation", { name: "Bereiche der Unterweisungen" })).toHaveCount(0);
  await worker.getByRole("link", { name: new RegExp(title) }).click();
  await expect(worker.getByText("Leiter vor jeder Benutzung prüfen.")).toBeVisible();
  await hydrated(worker);
  // Die richtige Antwort steht nirgends in der Seite.
  expect(await worker.content()).not.toContain("Eine wackelnde Leiter kippt.");
  await worker.getByRole("radio", { name: "Ja" }).check();
  await worker.getByRole("button", { name: "Antworten prüfen" }).click();
  await expect(worker.getByText("Eine wackelnde Leiter kippt.")).toBeVisible();
  await worker.getByRole("radio", { name: "Nein" }).check();
  await worker.getByRole("button", { name: "Antworten prüfen" }).click();
  await expect(worker.getByText("Bestanden. Jetzt fehlt noch das Gespräch.")).toBeVisible();

  // Rückfrage, die nur Unterweisende sehen.
  await worker.getByLabel("Ihre Frage").fill("Gilt das auch für Tritte?");
  await worker.getByRole("button", { name: "Frage senden" }).click();
  await expect(worker.getByRole("list", { name: "Meine Rückfragen" })).toContainText("Wartet auf Antwort.");
  expect((await worker.request.get("/unterweisungen/nachweis")).status()).toBe(403);
  await worker.goto("/unterweisungen/rueckfragen");
  await expect(worker.getByText("Gilt das auch für Tritte?")).toHaveCount(0);

  // 3. Büro: Rückfrage beantworten, Gespräch bestätigen.
  await office.goto("/unterweisungen/rueckfragen");
  const inquiry = office.getByRole("listitem").filter({ hasText: "Gilt das auch für Tritte?" });
  await hydrated(office);
  await inquiry.getByLabel("Antwort").fill("Ja, für alle Tritte.");
  await inquiry.getByRole("button", { name: "Antworten" }).click();
  await expect(inquiry).toHaveCount(0);
  await office.goto("/unterweisungen/gespraech");
  await hydrated(office);
  const talk = office.getByRole("form", { name: title });
  const confirmTalk = talk.getByRole("button", { name: "Gespräch bestätigen" });
  await expect(confirmTalk).toHaveAccessibleDescription("Erst Personen auswählen.");
  await talk.getByRole("checkbox", { name: /Willi Werker/ }).check();
  await expect(talk.getByText("Erst Personen auswählen.")).toHaveCount(0);
  await talk.getByRole("button", { name: "Gespräch mit 1 Person bestätigen" }).click();
  await expect(office.getByRole("list", { name: `Bestätigt: ${title}` })).toContainText("Willi Werker");

  // 4. Unterschreiben mit dem Finger.
  await worker.goto("/unterweisungen");
  await worker.getByRole("link", { name: new RegExp(title) }).click();
  await expect(worker.getByText("Ja, für alle Tritte.")).toBeVisible();
  await expect(worker.getByText(/mit Bea Büro/)).toBeVisible();
  await hydrated(worker);
  const sign = worker.getByRole("button", { name: "Unterschreiben", exact: true });
  await expect(sign).toBeDisabled();
  const field = worker.getByRole("img", { name: /Feld für die Unterschrift/ });
  await field.scrollIntoViewIfNeeded();
  const box = await field.boundingBox();
  if (!box) throw new Error("Unterschriftsfeld fehlt");
  await worker.mouse.move(box.x + 40, box.y + 80);
  await worker.mouse.down();
  await worker.mouse.move(box.x + 120, box.y + 30, { steps: 5 });
  await worker.mouse.move(box.x + 220, box.y + 90, { steps: 5 });
  await worker.mouse.up();
  await sign.click();
  await expect(worker.getByText(/^Erledigt am/)).toBeVisible();

  // 5. Nachweis mit Bild der Unterschrift; andere Personen von der Baustelle bekommen ihn nicht.
  const href =
    (await worker.getByRole("link", { name: "Nachweis herunterladen (PDF)" }).getAttribute("href")) ?? "";
  const pdf = await worker.request.get(href);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).includes("/Subtype /Image")).toBe(true);
  const other = await newPhone(newContext, base, "aworker2@example.test");
  expect((await other.request.get(href)).status()).toBe(404);

  // 6. Übersicht: Karte am Handy, Tabelle am Rechner.
  await office.goto(`/unterweisungen/uebersicht?q=${encodeURIComponent(title)}`);
  const row = office.getByRole("listitem").filter({ hasText: title });
  await expect(row).toContainText("gültig");
  await office.setViewportSize({ width: 1440, height: 900 });
  await expect(
    office.getByRole("table", { name: "Unterweisungen (Tabelle)" }).getByRole("rowheader"),
  ).toHaveText(["Willi Werker"]);
  await office.goto(`/unterweisungen/nachweise?q=${encodeURIComponent(title)}`);
  await expect(office.getByRole("table", { name: "Nachweise (Tabelle)" }).getByRole("rowheader")).toHaveText([
    "Willi Werker",
  ]);
});

/** Verbreiteter Aufbau: Die Startseite zeigt den Kurs in einem inneren Rahmen. */
const NESTED = {
  "start.html":
    '<!DOCTYPE html><html><head></head><body><iframe src="kurs.html" width="300" height="300"></iframe></body></html>',
  "kurs.html": TEST_PAGE,
};
/**
 * Der Rahmen läuft in einem eigenen Prozess. Dort teilt die Geräte-Emulation von Chromium die Größe
 * noch einmal durch die Pixeldichte, Tippen geht dann ins Leere. Mit Dichte 1 stimmt beides.
 */
const FRAME_PHONE = { ...devices["Pixel 7"], deviceScaleFactor: 1 };

test("Lernpaket: hochladen, ansehen, abgeschottet lernen, abgeschlossen", async ({ newContext, baseURL }) => {
  test.setTimeout(180_000);
  const base = baseURL ?? "";
  const office = await newPhone(newContext, base, "aoffice@example.test", FRAME_PHONE);
  const title = `Paket ${Date.now().toString(36)}`;
  await createTopic(office, title);
  await office.getByRole("radio", { name: /Lernpaket/ }).check();

  const upload = (name: string, buffer: Buffer) =>
    office.locator('input[type="file"]').setInputFiles({ name, mimeType: "application/zip", buffer });
  await upload("kaputt.zip", Buffer.from("kein Zip"));
  await expect(office.getByRole("alert").first()).toBeVisible();
  await upload("leitern.zip", Buffer.from(testPackage(NESTED)));
  await expect(office.getByText("Das Paket ist hochgeladen und geprüft.")).toBeVisible();

  // Vorschau: läuft, speichert aber nichts.
  await office.getByRole("link", { name: "Lernpaket ansehen" }).click();
  const finish = (page: Page) =>
    page
      .frameLocator("iframe")
      .frameLocator("iframe")
      .getByRole("button", { name: "Kurs abschließen" })
      .click();
  await finish(office);
  await expect(office.getByText(/In der Vorschau wird nichts gespeichert/)).toBeVisible();
  await office.getByRole("link", { name: "Thema" }).first().click();
  await hydrated(office);
  await expect(office.getByRole("radio", { name: /Lernpaket/ })).toBeChecked();
  await office.getByRole("textbox", { name: "Inhalt in Stichworten" }).fill("Leitern sicher benutzen");
  await publish(office);
  await assignWilli(office);

  const worker = await newPhone(newContext, base, "aworker1@example.test", FRAME_PHONE);
  await worker.goto("/unterweisungen");
  await worker.getByRole("link", { name: new RegExp(title) }).click();
  await worker.getByRole("link", { name: "Lernpaket starten" }).click();
  await expect(
    worker
      .frameLocator("iframe")
      .frameLocator("iframe")
      .getByRole("heading", { name: /Leitern sicher/ }),
  ).toBeVisible();

  // Abgeschottet: leerer Ursprung, kein Zugriff auf Cookies, App oder fremde Adressen.
  const src = (await worker.locator("iframe").getAttribute("src")) ?? "";
  const frame = worker.frames().find((f) => f.url().endsWith("/kurs.html"));
  if (!frame) throw new Error("Rahmen fehlt");
  const reach = await frame.evaluate(async () => {
    const attempt = async (action: () => unknown) => {
      try {
        await action();
        return "erlaubt";
      } catch {
        return "gesperrt";
      }
    };
    return {
      origin: window.origin,
      cookie: await attempt(() => document.cookie),
      app: await attempt(() => fetch("/api/health")),
      outside: await attempt(() => fetch("https://example.com/")),
      top: await attempt(() => window.top?.document.title),
    };
  });
  expect(reach).toEqual({
    origin: "null",
    cookie: "gesperrt",
    app: "gesperrt",
    outside: "gesperrt",
    top: "gesperrt",
  });
  // Falscher Schlüssel: keine Datei. Direkt geöffnet bleibt die Seite ebenfalls ohne Ursprung.
  expect((await worker.request.get(src.replace(/\/lernpaket\/./, "/lernpaket/~"))).status()).toBe(403);
  const direct = await worker.request.get(src);
  expect(direct.headers()["content-security-policy"]).toContain("sandbox allow-scripts");

  await finish(worker);
  await expect(worker.getByText("Geschafft. Das Lernpaket ist abgeschlossen.")).toBeVisible();
  await worker.getByRole("link", { name: "Weiter" }).click();
  await expect(worker.getByText("Bestanden. Jetzt fehlt noch das Gespräch.")).toBeVisible();
});

test("Standardthemen: Auswahl als Entwurf anlegen, Links zu Lernpaketen", async ({ newContext, baseURL }) => {
  test.setTimeout(120_000);
  const office = await newPhone(newContext, baseURL ?? "", "aoffice@example.test");
  await office.goto("/unterweisungen/themen/standard");
  await hydrated(office);
  const all = office.getByRole("checkbox", { name: "Alle auswählen" });
  await expect(all).not.toBeChecked();
  await expect(office.getByRole("button", { name: "Themen anlegen" })).toBeDisabled();
  await office.getByRole("checkbox", { name: /^Lärm/ }).check();
  // Zweites Fenster mit altem Stand: legt nichts doppelt an und sagt das auch.
  const stale = await office.context().newPage();
  await stale.route("**/api/live**", (route) => route.abort());
  await stale.goto("/unterweisungen/themen/standard");
  await hydrated(stale);
  await stale.getByRole("checkbox", { name: /^Lärm/ }).check();
  await office.getByRole("button", { name: "1 Thema anlegen" }).click();
  await expect(office.getByText(/1 Thema als Entwurf angelegt/)).toBeVisible();
  await expect(office.getByRole("checkbox", { name: /^Lärm/ })).toHaveCount(0);
  await stale.getByRole("button", { name: "1 Thema anlegen" }).click();
  await expect(stale.getByText("Diese Themen gibt es schon.")).toBeVisible();
  await stale.close();

  await office.getByRole("link", { name: "Zu den Themen" }).click();
  await office.getByRole("link", { name: /^Lärm/ }).click();
  await hydrated(office);
  await expect(office.getByRole("textbox", { name: "Lerntext" })).toHaveValue(/85 dB\(A\)/);
  await office.getByRole("radio", { name: /Lernpaket/ }).check();
  await expect(office.getByRole("link", { name: /^Lärm \(ZIP/ })).toHaveAttribute(
    "href",
    /^https:\/\/lernportal\.bgrci\.de\//,
  );
});
