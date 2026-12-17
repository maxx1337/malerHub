import { type PushMessage, toPushPayload } from "@/lib/push/subscription";

/** Nur serverseitig verwenden (über `server/push.ts`). Rein, damit testbar. */
export interface StoredSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Wie `web-push.sendNotification`: wirft bei Fehlern, mit `statusCode` bei HTTP-Fehlern. */
export type SendFn = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<unknown>;

/** Versand an gespeicherte Abos (gebunden an VAPID-Schlüssel), für Jobs injizierbar. */
export type PushSender = (
  subscriptions: StoredSubscription[],
  message: PushMessage,
) => Promise<{ sent: number; expired: string[] }>;

/**
 * Sendet an alle Abos. Abos, die der Push-Dienst als ungültig meldet (404/410, z. B. App
 * deinstalliert), werden als `expired` zurückgegeben und sollen gelöscht werden.
 * Fehler werden nur mit Statuscode geloggt (Endpunkt = Gerätekennung, nicht loggen).
 */
export async function deliverPush(
  subscriptions: StoredSubscription[],
  message: PushMessage,
  send: SendFn,
): Promise<{ sent: number; expired: string[] }> {
  const payload = toPushPayload(message);
  const results = await Promise.allSettled(
    subscriptions.map((s) =>
      send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload),
    ),
  );
  const expired: string[] = [];
  let sent = 0;
  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      sent++;
      return;
    }
    const status = (result.reason as { statusCode?: number } | null)?.statusCode;
    if (status === 404 || status === 410) expired.push(subscriptions[i]?.endpoint ?? "");
    else console.warn(`Push fehlgeschlagen (Status ${status ?? "Netzwerk"})`);
  });
  return { sent, expired };
}
