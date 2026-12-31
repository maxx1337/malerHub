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
 * - Updates: Ein neuer Service Worker wartet, bis die Seite ihn per `SKIP_WAITING` aktiviert (Hinweis
 *   „Neue Version“ in `PwaClient`). Nur der allererste übernimmt sofort. So bekommt keine offene Seite
 *   mitten in der Arbeit einen fremden Stand untergeschoben.
 * - Web Push im Declarative-Web-Push-Format (`{ web_push: 8030, notification }`, lib/push/subscription.ts),
 *   altes Format `{ title, body, url }` wird weiter verstanden. Zeigt die Benachrichtigung, setzt den
 *   Zähler am App-Symbol (`app_badge`) und öffnet beim Tipp die angegebene Seite.
 * - `pushsubscriptionchange`: erneuert das Abo und meldet es dem Server (`/api/push/abo`).
 *
 * Uploads ohne Netz übernimmt die Outbox in der Seite (IndexedDB), nicht der Service Worker.
 * Bei Änderungen an dieser Datei VERSION erhöhen.
 */
const VERSION = "9";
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
    ]).then(() => {
      // Erste Installation: sofort übernehmen. Sonst warten, bis die Seite zustimmt (SKIP_WAITING).
      if (!sw.registration.active) return sw.skipWaiting();
    }),
  );
});

sw.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") sw.skipWaiting();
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

/**
 * Push-Inhalt lesen: Declarative Web Push oder altes Format. Unbekanntes ergibt eine neutrale
 * Benachrichtigung (Push ohne Anzeige ist nicht erlaubt).
 * @param {unknown} parsed
 * @returns {{ title: string; body: string; url: string; tag: string; icon: string; badge: number | undefined }}
 */
function readPush(parsed) {
  /** @type {Record<string, unknown>} */
  const data = typeof parsed === "object" && parsed !== null ? /** @type {never} */ (parsed) : {};
  /** @type {Record<string, unknown>} */
  const n =
    data.web_push === 8030 && typeof data.notification === "object" && data.notification !== null
      ? /** @type {never} */ (data.notification)
      : { title: data.title, body: data.body, navigate: data.url };
  const badge = Number.parseInt(String(n.app_badge ?? ""), 10);
  return {
    title: typeof n.title === "string" && n.title ? n.title : "MalerHub",
    body: typeof n.body === "string" ? n.body : "",
    url: safePath(n.navigate),
    tag: typeof n.tag === "string" && n.tag ? n.tag : safePath(n.navigate),
    icon: safePath(n.icon) === "/" ? "/icons/icon-192.png" : safePath(n.icon),
    badge: Number.isFinite(badge) && badge >= 0 ? badge : undefined,
  };
}

/** Zähler am App-Symbol; ohne Badging API oder ohne Erlaubnis lautlos nichts. @param {number} count */
async function setBadge(count) {
  const nav =
    /** @type {{ setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }} */ (
      /** @type {unknown} */ (sw.navigator)
    );
  if (typeof nav.setAppBadge !== "function") return;
  try {
    if (count > 0) await nav.setAppBadge(count);
    else await (nav.clearAppBadge?.() ?? nav.setAppBadge(0));
  } catch {
    // Zähler ist nur ein Hinweis.
  }
}

sw.addEventListener("push", (event) => {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = event.data?.json();
  } catch {
    // Ungültiger Inhalt: neutrale Benachrichtigung.
  }
  const msg = readPush(parsed);
  event.waitUntil(
    Promise.all([
      sw.registration.showNotification(msg.title, {
        body: msg.body,
        // Symbol des Betriebs, falls der Server eines mitschickt.
        icon: msg.icon,
        // Einfarbige Form für die Android-Statusleiste (sonst weißes Quadrat).
        badge: "/icons/badge-96.png",
        lang: "de",
        // Gleiches Kennzeichen (sonst gleiche Seite) ersetzt die ältere Benachrichtigung, statt zu stapeln.
        tag: msg.tag,
        data: { url: msg.url },
      }),
      msg.badge === undefined ? undefined : setBadge(msg.badge),
    ]),
  );
});

sw.addEventListener("pushsubscriptionchange", (event) => {
  const change =
    /** @type {Event & { oldSubscription?: PushSubscription | null; newSubscription?: PushSubscription | null; waitUntil(p: Promise<unknown>): void }} */ (
      /** @type {unknown} */ (event)
    );
  change.waitUntil(
    (async () => {
      const old = change.oldSubscription;
      const next =
        change.newSubscription ??
        (old?.options.applicationServerKey
          ? await sw.registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: old.options.applicationServerKey,
            })
          : null);
      if (!next) return;
      // Cookie der Anmeldung geht mit (gleicher Ursprung). Ohne Anmeldung gleicht die App beim
      // nächsten Start ab (`PushSync`).
      await fetch("/api/push/abo", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldEndpoint: old?.endpoint ?? null, subscription: next.toJSON() }),
      }).catch(() => {});
    })(),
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
