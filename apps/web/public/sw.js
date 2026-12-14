// @ts-check
/// <reference lib="webworker" />
/**
 * Service Worker von MalerHub (bewusst ohne Framework, siehe ADR 0016).
 *
 * - Statische Dateien (`/_next/static`, `/icons`) werden zwischengespeichert (Cache-first, Hash im Namen).
 * - Seiten kommen immer vom Server (Network-first). Ohne Netz erscheint `/offline.html` (eigenständig).
 *   Seiten, API-Antworten und Fotos werden NICHT zwischengespeichert (Personendaten bleiben auf dem Server).
 * - Web Push: zeigt Benachrichtigungen; ein Tipp öffnet die angegebene Seite der App.
 *
 * Uploads ohne Netz übernimmt die Outbox in der Seite (IndexedDB), nicht der Service Worker.
 * Bei Änderungen an dieser Datei VERSION erhöhen.
 */
const VERSION = "1";
const STATIC_CACHE = `malerhub-static-v${VERSION}`;
const OFFLINE_URL = "/offline.html";
const MAX_STATIC_ENTRIES = 300;

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)));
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
    event.respondWith(networkOrOffline(event));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(event));
  }
  // Alles andere (API, Server Actions, RSC-Daten) geht unverändert ans Netz.
});

/** @param {FetchEvent} event */
async function networkOrOffline(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const offline = await caches.match(OFFLINE_URL);
    return offline ?? Response.error();
  }
}

/** @param {FetchEvent} event */
async function cacheFirst(event) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const res = await fetch(event.request);
  // Speichern im Hintergrund: die Seite bekommt die Datei sofort.
  if (res.ok) event.waitUntil(cache.put(event.request, res.clone()).then(() => trimCache(cache)));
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
