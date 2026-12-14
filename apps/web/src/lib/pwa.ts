/** Browser-Hilfen für die PWA (nur im Client aufrufen). */

/** Als App vom Home-/Startbildschirm geöffnet? */
export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Aktive Registrierung des Service Workers (nur im Produktions-Build, siehe PwaClient).
 * Wartet kurz, falls die Registrierung beim ersten Besuch noch läuft.
 */
export async function swRegistration(timeoutMs = 5_000): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  const timeout = new Promise<undefined>((resolve) => setTimeout(resolve, timeoutMs));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  const reg = await swRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? null;
}
