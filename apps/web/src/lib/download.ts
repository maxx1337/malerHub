export const DOWNLOAD_EVENT = "malerhub:download";

/**
 * Als App auf dem iPhone-Startbildschirm: Dort öffnet ein Download die Datei anstelle der App, ohne
 * Weg zurück. `standalone` gibt es nur in Safari.
 */
export const isIosHomeScreen = () => (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Datei vom eigenen Server holen. Auf dem iPhone über das Teilen-Menü (`DownloadHandler`). */
export function downloadFile(url: string) {
  if (isIosHomeScreen()) window.dispatchEvent(new CustomEvent(DOWNLOAD_EVENT, { detail: url }));
  else window.location.assign(url);
}
