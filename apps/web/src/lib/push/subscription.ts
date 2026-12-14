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
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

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
}

/** VAPID-Schlüssel (Base64url) in das Format für `pushManager.subscribe`. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}
