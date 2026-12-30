/** Push auf diesem Gerät: Zustand ermitteln und einschalten (nur im Client aufrufen). */
import { detectPlatform } from "@/lib/device";
import { isStandalone, swRegistration } from "@/lib/pwa";
import { savePushSubscription } from "@/server/push-actions";
import { base64UrlToBytes } from "./subscription";

export type PushSupport =
  | { state: "not-configured" | "ios-install-first" | "unsupported" | "denied" }
  | { state: "ready"; subscription: PushSubscription | null };

/** Kann dieses Gerät Push, und gibt es schon ein erlaubtes Abo? Fragt nie nach der Erlaubnis. */
export async function pushSupport(vapidPublicKey: string | undefined): Promise<PushSupport> {
  if (!vapidPublicKey) return { state: "not-configured" };
  // iPhone: nur als App vom Home-Bildschirm (ab iOS 16.4).
  if (detectPlatform(navigator.userAgent) === "ios" && !isStandalone()) return { state: "ios-install-first" };
  // Beim ersten Besuch kann die Registrierung noch laufen: kurz warten.
  const reg = "Notification" in window && "PushManager" in window ? await swRegistration(5_000) : undefined;
  if (!reg) return { state: "unsupported" };
  if (Notification.permission === "denied") return { state: "denied" };
  const sub = await reg.pushManager.getSubscription();
  return { state: "ready", subscription: Notification.permission === "granted" ? sub : null };
}

/**
 * Erlaubnis abfragen und Abo speichern. Direkt aus einem Tipp aufrufen, ohne `await` davor: Safari zeigt
 * die Abfrage sonst nicht. `dismissed`: Abfrage ohne Antwort geschlossen, erneutes Fragen ist möglich.
 */
export async function enablePush(vapidPublicKey: string): Promise<"on" | "denied" | "dismissed"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "dismissed";
  const reg = await swRegistration(5_000);
  if (!reg) throw new Error("Kein Service Worker");
  // Altes Abo (z. B. von einer früheren Anmeldung auf diesem Gerät) ersetzen.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToBytes(vapidPublicKey),
  });
  const saved = await savePushSubscription(sub.toJSON()).catch(() => ({ ok: false }));
  if (!saved.ok) {
    await sub.unsubscribe();
    throw new Error("Abo nicht gespeichert");
  }
  return "on";
}
