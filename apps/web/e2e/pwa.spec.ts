import { expect, test } from "./fixtures";
import { openMore, ownerSql, signInWithInvite, signInWithSession } from "./helpers";

test("Manifest, Icons und Service Worker werden ausgeliefert", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const json = await manifest.json();
  expect(json).toMatchObject({ name: "MalerHub", lang: "de", display: "standalone", start_url: "/" });
  // Querformat (Tablet) und Desktop-Fenster nicht sperren; offenes Fenster wiederverwenden.
  expect(json).not.toHaveProperty("orientation");
  expect(json.launch_handler).toEqual({ client_mode: ["navigate-existing", "auto"] });
  for (const icon of json.icons as { src: string }[]) {
    expect((await request.get(icon.src)).status()).toBe(200);
  }
  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
});

test("ohne Netz zeigt die App die Offline-Seite und einen Hinweis", async ({ page, context }) => {
  await page.goto("/anmelden");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  await expect(page.getByRole("status").filter({ hasText: "Keine Verbindung" })).toBeVisible();
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: "Keine Verbindung" })).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("link", { name: "Erneut versuchen" }).click();
  await expect(page).toHaveURL(/\/anmelden$/);
});

// Simulierte Kamera und Benachrichtigungen nur in Chromium (Projekt android).
test("Dieses Handy: Kamera prüfen und Benachrichtigungen anbieten", { tag: "@kamera" }, async ({
  page,
  context,
  baseURL,
}) => {
  // Headless-Chromium meldet Benachrichtigungen sonst als „blockiert“ (wie nach Ablehnen).
  await context.grantPermissions(["camera", "notifications"]);
  await signInWithInvite(context, page, "aworker2@example.test", baseURL ?? "");
  await (await openMore(page)).getByRole("link", { name: "Dieses Gerät" }).click();
  await expect(page.getByRole("heading", { name: "Dieses Handy" })).toBeVisible();

  // Kamera: simuliertes Testbild (playwright.config.ts), keine Galerie-Auswahl.
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Kamera öffnen" }).click();
  await page.getByRole("button", { name: "Foto aufnehmen" }).click();
  await expect(page.getByRole("img", { name: "Aufgenommenes Foto" })).toBeVisible();
  await page.getByRole("button", { name: "Fertig" }).click();
  await expect(page.getByText("Die Kamera funktioniert.")).toBeVisible();

  // Push: Erlaubnis wird erst nach Tipp abgefragt – hier nur das Angebot prüfen.
  await expect(page.getByRole("button", { name: "Benachrichtigungen einschalten" })).toBeVisible();
  await expect(page.getByText("Alle Fotos sind hochgeladen.")).toBeVisible();
});

// Regression: Die App fragt 4K an. Das simulierte Gerät (Windows) fiel dabei aus und blieb danach für
// den ganzen Browser verschwunden (fixtures.ts, FAKE_CAMERA_LIMIT). Mehrere Aufnahmen hintereinander.
test("Kamera: mehrere Aufnahmen hintereinander", { tag: "@kamera" }, async ({ page, context, baseURL }) => {
  await context.grantPermissions(["camera"]);
  await signInWithSession(context, page, "aworker2@example.test", baseURL ?? "");
  await page.goto("/geraet");
  await page.getByRole("button", { name: "Kamera öffnen" }).click();
  for (let round = 0; round < 3; round++) {
    await page.getByRole("button", { name: "Foto aufnehmen" }).click();
    await expect(page.getByRole("img", { name: "Aufgenommenes Foto" })).toBeVisible();
    if (round < 2) await page.getByRole("button", { name: "Neu aufnehmen" }).click();
  }
  await expect(page.getByText("Keine Kamera gefunden.")).toHaveCount(0);
});

// Erwartet Android-Kennung (Chrome-Schritte), daher nur Projekt android (Tag wie der Test oben).
test("Installationsanleitung: Hinweis auf der Startseite, Schritte je nach Handy", {
  tag: "@kamera",
}, async ({ newContext, page, context, baseURL }) => {
  // Test-Sitzung statt Einladung: die Einladungs-Schnittstelle ist auf 10 Aufrufe je 5 Minuten begrenzt.
  await signInWithSession(context, page, "aworker2@example.test", baseURL ?? "");
  // Startseite (Browser, nicht installiert): Hinweis führt zur Anleitung.
  await page.getByRole("link", { name: /Noch nicht als App installiert/ }).click();
  await expect(page.getByRole("heading", { name: "Dieses Handy" })).toBeVisible();
  await expect(page.getByText("Bitte die App auf Ihr Handy legen")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Schritt 1: Menü öffnen/ })).toBeVisible();
  await expect(page.getByText("Safari")).toHaveCount(0);

  // iPhone ab iOS 26 (Safari meldet OS 18_6 und Version/26): Teilen steckt im Menü „•••“.
  const ios = (os: string, version: string) =>
    `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Mobile/15E148 Safari/604.1`;
  const iphone = await newContext({ userAgent: ios("18_6", "26.0") });
  const iphonePage = await iphone.newPage();
  await signInWithSession(iphone, iphonePage, "aworker2@example.test", baseURL ?? "");
  await iphonePage.goto("/geraet");
  await expect(iphonePage.getByRole("heading", { name: /Schritt 1: Menü öffnen/ })).toBeVisible();
  await expect(iphonePage.getByRole("heading", { name: /Schritt 2: .*Teilen/ })).toBeVisible();
  await expect(iphonePage.getByRole("heading", { name: /Schritt 3: .*Zum Home-Bildschirm/ })).toBeVisible();
  await expect(
    iphonePage.getByText("Auf dem iPhone gehen Benachrichtigungen sonst gar nicht."),
  ).toBeVisible();
  // Die andere Safari-Ansicht lässt sich aufklappen.
  await iphonePage.getByText(/direkt ein Teilen-Symbol/).click();
  await expect(iphonePage.getByRole("heading", { name: /Schritt 1: Teilen antippen/ })).toBeVisible();
  await iphone.close();

  // iPhone ab iOS 27: „Seitenmenü“ (drei Striche) in der Adressleiste.
  const ios27 = await newContext({ userAgent: ios("18_6", "27.0") });
  const ios27Page = await ios27.newPage();
  await signInWithSession(ios27, ios27Page, "aworker2@example.test", baseURL ?? "");
  await ios27Page.goto("/geraet");
  await expect(ios27Page.getByText(/auf das Symbol mit den drei Strichen/)).toBeVisible();
  await expect(
    ios27Page.getByRole("heading", { name: /Schritt 3: .*Zu Home-Bildschirm hinzufügen/ }),
  ).toBeVisible();
  // Die beiden anderen Ansichten sind aufklappbar.
  await expect(ios27Page.getByText(/drei Punkte \(•••\)\? Dann diese Schritte/)).toBeVisible();
  await expect(ios27Page.getByText(/direkt ein Teilen-Symbol/)).toBeVisible();
  await ios27.close();

  // iPhone bis iOS 18: Teilen-Symbol direkt in der Leiste.
  const old = await newContext({ userAgent: ios("18_5", "18.5") });
  const oldPage = await old.newPage();
  await signInWithSession(old, oldPage, "aworker2@example.test", baseURL ?? "");
  await oldPage.goto("/geraet");
  await expect(oldPage.getByRole("heading", { name: /Schritt 1: Teilen antippen/ })).toBeVisible();
  await expect(oldPage.getByRole("heading", { name: /Schritt 2: .*Zum Home-Bildschirm/ })).toBeVisible();
  await old.close();
});

test.describe("Neue Version (Build-Abgleich)", () => {
  // Geprüft wird der Weg über `/api/version`, nicht der Service Worker. Steuert er die Seite, laufen
  // ihre Anfragen in WebKit an `route` vorbei (je nach Tempo, lokal unter Windows immer), und der
  // Test sähe den echten Build. Daher hier ohne Service Worker.
  test.use({ serviceWorkers: "block" });

  test("Neue Version: Hinweis nach Deployment, Laden auf Tipp", async ({ page, context, baseURL }) => {
    await signInWithSession(context, page, "aworker2@example.test", baseURL ?? "");
    await expect(page.getByText("Neue Version verfügbar.")).toHaveCount(0);
    // Server meldet einen anderen Build (wie nach einem Deployment).
    await page.route("/api/version", (route) => route.fulfill({ json: { build: "neuer-build" } }));
    await page.evaluate(() => {
      (window as Window & { beforeReload?: boolean }).beforeReload = true;
    });
    // Zurück in die App; wiederholen, falls die Seite den Listener noch nicht angehängt hat (Hydrierung).
    await expect(async () => {
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(page.getByText("Neue Version verfügbar.")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole("button", { name: "Jetzt laden" }).click();
    await expect
      .poll(() => page.evaluate(() => (window as Window & { beforeReload?: boolean }).beforeReload ?? false))
      .toBe(false);
  });
});

test("Zähler am App-Symbol: Büro sieht neue Meldungen, Ansehen der Liste setzt zurück", async ({
  page,
  context,
  baseURL,
}) => {
  // Badging API aufzeichnen (Headless-Browser zeigen kein App-Symbol).
  await context.addInitScript(() => {
    const calls: number[] = [];
    Object.assign(window, { badgeCalls: calls });
    Object.assign(navigator, {
      setAppBadge: async (n?: number) => void calls.push(n ?? 0),
      clearAppBadge: async () => void calls.push(0),
    });
  });
  await signInWithSession(context, page, "aoffice@example.test", baseURL ?? "");
  ownerSql(
    "insert into reports (tenant_id, kind, text, created_by, idempotency_key) " +
      "select u.tenant_id, 'material', 'Badge-Test', u.id, gen_random_uuid() from users u " +
      "join tenants t on t.id = u.tenant_id where t.slug = 'muster-maler' and u.role_key = 'worker' limit 1",
  );
  const badge = async () => (await (await page.request.get("/api/badge")).json()).count as number;
  expect(await badge()).toBeGreaterThan(0);

  await page.goto("/meldungen/alle");
  await expect(page.getByRole("heading", { name: "Meldungen" })).toBeVisible();
  await expect.poll(badge).toBe(0);
  await expect
    .poll(() => page.evaluate(() => (window as Window & { badgeCalls?: number[] }).badgeCalls?.at(-1)))
    .toBe(0);
});
