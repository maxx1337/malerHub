// @ts-check
/// <reference lib="webworker" />
/**
 * Service Worker von MalerHub (bewusst ohne Framework, siehe ADR 0015).
 *
 * - Statische Dateien (`/_next/static`, `/icons`) werden zwischengespeichert (Cache-first, Hash im Namen).
 * - Seiten kommen immer vom Server (Network-first). Ohne Netz erscheint `/offline`.
 *   Seiten, API-Antworten und Fotos werden NICHT zwischengespeichert (Personendaten bleiben auf dem Server).
 * - Web Push: zeigt Benachrichtigungen; ein Tipp öffnet die angegebene Seite der App.
 *
 * Uploads ohne Netz übernimmt die Outbox in der Seite (IndexedDB), nicht der Service Worker.
 * Bei Änderungen an dieser Datei VERSION erhöhen.
 */
const VERSION = "1";
const STATIC_CACHE = `malerhub-static-v${VERSION}`;
/** Offline-Seite samt ihrer Dateien: eigener Cache, wird nie gekürzt (bleibt in sich stimmig). */
const OFFLINE_CACHE = `malerhub-offline-v${VERSION}`;
const OFFLINE_URL = "/offline";
const MAX_STATIC_ENTRIES = 300;

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

sw.addEventListener("install", (event) => {
  event.waitUntil(precacheOfflinePage().then(() => sw.skipWaiting()));
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const current = [STATIC_CACHE, OFFLINE_CACHE];
      await Promise.all(keys.filter((k) => !current.includes(k)).map((k) => caches.delete(k)));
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
    event.respondWith(cacheFirst(request));
  }
  // Alles andere (API, Server Actions, RSC-Daten) geht unverändert ans Netz.
});

/** Offline-Seite samt ihrer CSS/JS-Dateien vorab speichern. */
async function precacheOfflinePage() {
  const cache = await caches.open(OFFLINE_CACHE);
  const res = await fetch(OFFLINE_URL, { cache: "no-store" });
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(OFFLINE_URL, res);
  const assets = new Set(html.match(/\/_next\/static\/[^"'\s)]+/g) ?? []);
  await Promise.all([...assets].map((asset) => cache.add(asset).catch(() => {})));
}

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

/** @param {Request} request */
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) {
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(request, res.clone());
    await trimCache(cache);
  }
  return res;
}

/** Älteste Einträge entfernen, damit alte Builds den Speicher nicht füllen. @param {Cache} cache */
async function trimCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - MAX_STATIC_ENTRIES;
  for (const key of keys.slice(0, Math.max(0, excess))) await cache.delete(key);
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
