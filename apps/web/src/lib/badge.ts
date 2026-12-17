/**
 * Zähler am App-Symbol (Badging API). Gleiche Logik im Vordergrund (hier) und im Service Worker
 * (`sw.js`, beim Push). Ohne Unterstützung (Firefox, Safari im Browser-Tab) passiert nichts.
 * iPhone: sichtbar erst, wenn Benachrichtigungen erlaubt sind.
 */
type BadgeNavigator = {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** Ereignis an `window`: Zählerstand neu vom Server holen (z. B. nach „erledigt“). */
export const BADGE_CHANGED = "malerhub:badge-changed";

export async function applyBadge(
  count: number,
  nav: BadgeNavigator = navigator as BadgeNavigator,
): Promise<void> {
  if (typeof nav.setAppBadge !== "function") return;
  try {
    if (count > 0) await nav.setAppBadge(Math.trunc(count));
    else await (nav.clearAppBadge?.() ?? nav.setAppBadge(0));
  } catch {
    // z. B. Erlaubnis fehlt (iPhone) oder Dokument nicht aktiv: Zähler ist nur ein Hinweis.
  }
}

/** Zählerstand vom Server holen und setzen. Ohne Netz bleibt der letzte Stand stehen. */
export async function syncBadge(fetchFn: typeof fetch = fetch): Promise<void> {
  try {
    const res = await fetchFn("/api/badge", { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return;
    const { count } = (await res.json()) as { count?: unknown };
    if (typeof count === "number") await applyBadge(count);
  } catch {
    // Offline: nichts tun.
  }
}
