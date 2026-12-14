/** Browser-Hilfen für die PWA (nur im Client aufrufen). */

/** Als App vom Home-/Startbildschirm geöffnet? */
export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Registrierung des Service Workers (nur im Produktions-Build vorhanden, siehe PwaClient). */
export async function swRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration("/");
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  const reg = await swRegistration();
  return (await reg?.pushManager?.getSubscription()) ?? null;
}
