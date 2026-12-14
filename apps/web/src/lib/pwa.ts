/** Browser-Hilfen für die PWA (nur im Client aufrufen). */
import { deletePushSubscription } from "@/server/push-actions";

/** Als App vom Home-/Startbildschirm geöffnet? */
export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Registrierung des Service Workers (nur im Produktions-Build, siehe PwaClient).
 * `waitMs`: so lange warten, falls die Registrierung beim ersten Besuch noch läuft.
 */
export async function swRegistration(waitMs = 0): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  const reg = await navigator.serviceWorker.getRegistration("/");
  if (reg?.active || !waitMs) return reg;
  let timer: number | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(resolve, waitMs);
  });
  return Promise.race([navigator.serviceWorker.ready, timeout]).finally(() => clearTimeout(timer));
}

/** Abo dieses Geräts beim Server löschen und im Browser beenden (Ausschalten, Abmelden). */
export async function unsubscribeThisDevice(): Promise<void> {
  const sub = await (await swRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await deletePushSubscription(sub.endpoint);
  await sub.unsubscribe();
}
