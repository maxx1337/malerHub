import { swRegistration } from "@/lib/pwa";
import { syncPushSubscription } from "@/server/push-actions";

/**
 * Beim App-Start: vorhandenes Abo dieses Geräts dem Server melden (idempotent). Fängt Abos ab, die
 * der Push-Dienst erneuert hat, während niemand angemeldet war. Fragt nie nach einer Erlaubnis.
 */
export async function resyncPushSubscription(): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const sub = await (await swRegistration())?.pushManager.getSubscription();
  if (sub) await syncPushSubscription(sub.toJSON());
}
