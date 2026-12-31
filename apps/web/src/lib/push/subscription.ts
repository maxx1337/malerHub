import { z } from "zod";

/**
 * Push-Dienste der Browser-Hersteller. Nur an diese Adressen sendet der Server
 * (sonst könnte ein manipuliertes Abo den Server beliebige Adressen aufrufen lassen).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge (Android), Samsung Internet
  /^(.+\.)?push\.apple\.com$/, // Safari (iPhone ab iOS 16.4 als Home-Bildschirm-App)
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^(.+\.)?notify\.windows\.com$/, // Edge (Windows)
];

export function isAllowedPushEndpoint(value: string): boolean {
  const url = URL.parse(value);
  if (url?.protocol !== "https:" || url.port || url.username || url.password) return false;
  return PUSH_HOSTS.some((host) => host.test(url.hostname));
}

const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** Wie `PushSubscription.toJSON()` im Browser. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(2048).refine(isAllowedPushEndpoint, "Unbekannter Push-Dienst"),
  keys: z.object({ p256dh: base64url.length(87), auth: base64url.min(16).max(32) }),
});

/**
 * Inhalt einer Benachrichtigung. Läuft über die Push-Dienste von Google/Apple/Mozilla
 * (Ende-zu-Ende-verschlüsselt), trotzdem: **keine Namen oder andere Personendaten** –
 * nur ein neutraler Hinweis und der Pfad in der App.
 */
export interface PushMessage {
  title: string;
  body: string;
  /** Pfad innerhalb der App, z. B. `/geraet`. */
  url: string;
  /**
   * Hinweise mit gleichem Kennzeichen ersetzen sich auf dem Gerät. Fehlt: der Pfad. Nötig, wenn verschiedene
   * Anlässe auf dieselbe Seite führen, sonst verdrängt der spätere den früheren.
   */
  tag?: string;
  /** Zähler am App-Symbol (absoluter Stand vom Server, nie „+1“). Fehlt: Badge bleibt unverändert. */
  badge?: number;
  /** Symbol des Betriebs (Pfad in der App). Fehlt: MalerHub-Symbol. */
  icon?: string;
}

/** Kennung des Declarative-Web-Push-Formats (W3C Push API, „Hommage an RFC 8030“). */
export const DECLARATIVE_PUSH_MAGIC = 8030;

/**
 * Inhalt, wie er an den Push-Dienst geht: Declarative Web Push. Safari (ab 18.4, iPhone als
 * Home-Bildschirm-App) zeigt ihn ohne Service Worker an und setzt `app_badge` selbst; alle anderen
 * Browser geben ihn an `push` in `sw.js`, der dasselbe Format liest. `mutable: false`: Safari
 * weckt den Service Worker dafür nicht auf. `navigate` ist ein Pfad, aufgelöst gegen den Scope.
 */
export function toPushPayload(message: PushMessage): string {
  return JSON.stringify({
    web_push: DECLARATIVE_PUSH_MAGIC,
    notification: {
      title: message.title,
      body: message.body,
      navigate: message.url,
      lang: "de",
      dir: "ltr",
      ...(message.tag ? { tag: message.tag } : {}),
      ...(message.icon ? { icon: message.icon } : {}),
      ...(message.badge === undefined ? {} : { app_badge: String(Math.max(0, Math.trunc(message.badge))) }),
    },
  });
}

/** VAPID-Schlüssel (Base64url) in das Format für `pushManager.subscribe`. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}
