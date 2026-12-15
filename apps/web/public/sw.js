// @ts-check
/// <reference lib="webworker" />
/**
 * Service Worker von MalerHub (bewusst ohne Framework, siehe ADR 0017).
 *
 * - Statische Dateien (`/_next/static`, `/icons`) werden zwischengespeichert (Cache-first, Hash im Namen).
 * - Seiten kommen immer vom Server (Network-first). Ohne Netz erscheint `/offline.html` (eigenständig).
 *   Seiten, API-Antworten und Fotos werden NICHT zwischengespeichert (Personendaten bleiben auf dem Server).
 * - Einzige Ausnahme (ADR 0026): die statische Erfassungsseite `/meldungen/neu` ohne Serverdaten.
 *   Sie wird samt ihrer Dateien bei `install` und nach jedem erfolgreichen Online-Aufruf einer Seite
 *   unter `/meldungen` neu gespeichert (eigener Cache, wird nicht gekürzt; bei einem Update bleibt der
 *   alte Stand, bis der neue gefüllt ist). Ohne Netz bekommen Navigationen auf `/meldungen…` diese Seite.
 * - Web Push: zeigt Benachrichtigungen; ein Tipp öffnet die angegebene Seite der App.
 *
 * Uploads ohne Netz übernimmt die Outbox in der Seite (IndexedDB), nicht der Service Worker.
 * Bei Änderungen an dieser Datei VERSION erhöhen.
 */
const VERSION = "2";
const STATIC_CACHE = `malerhub-static-v${VERSION}`;
const REPORT_CACHE = `malerhub-report-v${VERSION}`;
const OFFLINE_URL = "/offline.html";
const REPORT_URL = "/meldungen/neu";
const MAX_STATIC_ENTRIES = 300;

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

sw.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(STATIC_CACHE).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" }))),
      // Erfassungsseite: Fehler verhindern die Installation nicht (dann nur die Offline-Seite).
      fetch(new Request(REPORT_URL, { cache: "reload" }))
        .then(cacheReportPage)
        .catch(() => {}),
    ]).then(() => sw.skipWaiting()),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // Konnte `install` die Erfassungsseite nicht laden: alten Stand übernehmen statt sie zu verlieren.
      const current = await caches.open(REPORT_CACHE);
      if (!(await current.match(REPORT_URL))) {
        for (const key of keys.filter((k) => k.startsWith("malerhub-report-") && k !== REPORT_CACHE)) {
          const old = await caches.open(key);
          if (!(await old.match(REPORT_URL))) continue;
          for (const request of await old.keys()) {
            const res = await old.match(request);
            if (res) await current.put(request, res);
          }
          break;
        }
      }
      await Promise.all(
        keys.filter((k) => k !== STATIC_CACHE && k !== REPORT_CACHE).map((k) => caches.delete(k)),
      );
      await sw.registration.navigationPreload?.enable();
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkOrOffline(event, url));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(event));
  }
  // Alles andere (API, Server Actions, RSC-Daten) geht unverändert ans Netz.
});

/** @param {URL} url */
const isReportPath = (url) => /^\/meldungen(\/|$)/.test(url.pathname);

/** @param {FetchEvent} event @param {URL} url */
async function networkOrOffline(event, url) {
  try {
    const res = (await event.preloadResponse) ?? (await fetch(event.request));
    if (url.pathname === REPORT_URL && !url.search) {
      event.waitUntil(cacheReportPage(res.clone()).catch(() => {}));
    } else if (isReportPath(url) && res.ok) {
      // Online in den Meldungen: Erfassungsseite im Hintergrund erneuern (passend zum aktuellen Build).
      event.waitUntil(
        fetch(new Request(REPORT_URL, { cache: "no-cache" }))
          .then(cacheReportPage)
          .catch(() => {}),
      );
    }
    return res;
  } catch {
    const fallback = isReportPath(url) ? await caches.match(REPORT_URL) : undefined;
    return fallback ?? (await caches.match(OFFLINE_URL)) ?? Response.error();
  }
}

/**
 * Erfassungsseite und alle in ihr genannten Dateien unter `/_next/static/` speichern. Erst wenn
 * alle Dateien geladen sind, wird gespeichert: zuerst die Dateien, zuletzt die Seite (sonst passen
 * sie nicht zusammen); veraltete Dateien werden danach entfernt. Vorhandene Dateien (Hash im Namen)
 * werden nicht erneut geladen.
 * @param {Response} res
 */
async function cacheReportPage(res) {
  if (!res.ok || res.redirected || res.type !== "basic") return;
  const html = await res.clone().text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s\\<>()&]+/g) ?? [])];
  const cache = await caches.open(REPORT_CACHE);
  const files = await Promise.all(
    assets.map(async (path) => {
      if (await cache.match(path)) return undefined;
      const file = (await caches.match(path)) ?? (await fetch(path));
      if (!file.ok) throw new Error("Datei fehlt");
      return /** @type {const} */ ([path, file]);
    }),
  );
  for (const entry of files) if (entry) await cache.put(entry[0], entry[1]);
  await cache.put(REPORT_URL, res);
  const keep = new Set([REPORT_URL, ...assets]);
  for (const key of await cache.keys()) {
    const { pathname, search } = new URL(key.url);
    if (!keep.has(pathname + search)) await cache.delete(key);
  }
}

/** @param {FetchEvent} event */
async function cacheFirst(event) {
  // Sucht in allen Caches (auch in den Dateien der Erfassungsseite).
  const cached = await caches.match(event.request);
  if (cached) return cached;
  const res = await fetch(event.request);
  // Speichern im Hintergrund: die Seite bekommt die Datei sofort.
  if (res.ok) {
    event.waitUntil(
      caches
        .open(STATIC_CACHE)
        .then((cache) => cache.put(event.request, res.clone()).then(() => trimCache(cache))),
    );
  }
  return res;
}

/** Älteste Einträge entfernen, damit alte Builds den Speicher nicht füllen. @param {Cache} cache */
async function trimCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - MAX_STATIC_ENTRIES;
  for (const key of keys.slice(0, Math.max(0, excess))) {
    if (new URL(key.url).pathname !== OFFLINE_URL) await cache.delete(key);
  }
}

/** Nur Pfade innerhalb der App öffnen (kein offener Redirect über Push-Inhalte). @param {unknown} value */
function safePath(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

sw.addEventListener("push", (event) => {
  /** @type {{ title?: unknown; body?: unknown; url?: unknown }} */
  let data = {};
  try {
    const parsed = event.data?.json();
    if (typeof parsed === "object" && parsed !== null) data = parsed;
  } catch {
    // Ungültiger Inhalt: neutrale Benachrichtigung zeigen (Push ohne Anzeige ist nicht erlaubt).
  }
  const title = typeof data.title === "string" ? data.title : "MalerHub";
  event.waitUntil(
    sw.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      lang: "de",
      data: { url: safePath(data.url) },
    }),
  );
});

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data?.url), sw.location.origin).href;
  event.waitUntil(
    (async () => {
      // Nur kontrollierte Fenster lassen sich umleiten (navigate); sonst neues Fenster öffnen.
      const windows = await sw.clients.matchAll({ type: "window" });
      const existing = windows.find((c) => c.url === target) ?? windows[0];
      try {
        if (existing) {
          const focused = await existing.focus();
          if (focused.url !== target) await focused.navigate(target);
          return;
        }
      } catch {
        // Fenster nicht steuerbar: weiter mit neuem Fenster.
      }
      await sw.clients.openWindow(target);
    })(),
  );
});
