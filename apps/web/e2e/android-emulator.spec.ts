import { _android, type AndroidDevice, expect, test } from "./fixtures";
import { signInWithSession, waitForOfflineData } from "./helpers";

/**
 * Echtes Chrome im Android-Emulator (nachts, `.github/workflows/android-emulator.yml`, Projekt
 * `android-emulator`): Service Worker, Cache und IndexedDB von Android-Chrome statt simuliertem Handy.
 * Kaltstart ohne Netz (Chrome wird beendet und neu gestartet) → Meldung erfassen → online → genau einmal.
 *
 * Die App ist im Emulator über `adb reverse tcp:3100 tcp:3100` als `localhost` erreichbar. „Ohne Netz“
 * kommt aus der Netzwerk-Emulation von Chrome: Ein Flugmodus im Emulator würde den adb-Tunnel nicht
 * trennen. Anmeldung über eine Test-Sitzung (kein virtueller Passkey auf dem Gerät).
 */
let device: AndroidDevice | undefined;

test.beforeAll(async () => {
  [device] = await _android.devices();
  if (!device) throw new Error("Kein Android-Emulator über adb gefunden");
});

test.afterAll(async () => {
  await device?.close();
});

test("Chrome im Emulator: Meldung nach Kaltstart ohne Netz kommt online genau einmal an", async ({
  baseURL,
}) => {
  const base = baseURL ?? "";
  const phone = device;
  if (!phone) throw new Error("Kein Android-Emulator");

  // 1. Online anmelden und „Meldungen“ öffnen: Seite und Daten für die Erfassung ohne Netz liegen ab.
  const online = await phone.launchBrowser({ baseURL: base });
  const first = await online.newPage();
  // Echtes Chrome kann Push: Ohne `PushManager` erscheint die Frage nach Benachrichtigungen nicht und
  // verdeckt die Startseite nicht (geprüft in pwa.spec.ts).
  await first.addInitScript(() => {
    Reflect.deleteProperty(window, "PushManager");
  });
  await signInWithSession(online, first, "aworker1@example.test", base);
  await first.goto("/meldungen");
  await expect(first.getByRole("heading", { name: "Neue Meldung", exact: true })).toBeVisible();
  await waitForOfflineData(first);
  // Wie am Handy: App in den Hintergrund, dabei schreibt Chrome die Cookies auf die Platte. Sonst geht
  // das Sitzungscookie beim harten Beenden durch launchBrowser verloren (Chrome sichert sie verzögert).
  await phone.shell("input keyevent KEYCODE_HOME");
  await first.waitForTimeout(5_000);
  await online.close();

  // 2. Kaltstart ohne Netz: launchBrowser beendet Chrome und startet es neu (gleiches Profil).
  const offline = await phone.launchBrowser({ baseURL: base, offline: true });
  const page = await offline.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();
  await page.getByRole("link", { name: "Meldung erfassen" }).click();
  await expect(page.getByRole("heading", { name: "Neue Meldung" })).toBeVisible();
  await expect(page.getByText("Wird gesendet als Willi")).toBeVisible();

  const text = `Emulator ohne Netz (${Date.now()})`;
  await page.getByRole("radio", { name: /Material fehlt/ }).check();
  await page.getByLabel("Baustelle").selectOption({ label: "2026-041 – Treppenhaus streichen" });
  await page.getByLabel("Was ist los?").fill(text);
  await page.getByRole("button", { name: "Meldung abschicken" }).click();
  await expect(page.getByText("1 Meldung wartet")).toBeVisible();

  // 3. Wieder online: genau einmal gesendet.
  await offline.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  try {
    await expect(page.getByText("1 Meldung wartet")).toHaveCount(0, { timeout: 60_000 });
  } catch (error) {
    // Im Emulator gibt es keinen Trace: Zustand für die Fehlersuche anhängen (Cookie nur mit Namen).
    const info = test.info();
    await info.attach("seite.png", { body: await page.screenshot(), contentType: "image/png" });
    await info.attach("seite.txt", {
      body: await page.locator("body").innerText(),
      contentType: "text/plain",
    });
    const cookies = (await offline.cookies()).map((c) => c.name).join(", ") || "(keine)";
    await info.attach("cookies.txt", { body: cookies, contentType: "text/plain" });
    throw error;
  }
  await page.goto("/meldungen");
  const mine = page
    .getByRole("list", { name: "Meine Meldungen" })
    .getByRole("listitem")
    .filter({ hasText: text });
  await expect(mine).toHaveCount(1);
  await page.reload();
  await expect(mine).toHaveCount(1);
  await offline.close();
});
