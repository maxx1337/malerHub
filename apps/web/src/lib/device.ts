/** Grobe Plattform-Erkennung nur für passende Hilfetexte (wird nicht gespeichert). */
export type Platform = "ios" | "android" | "other";

export function detectPlatform(userAgent: string): Platform {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && /Mobile/i.test(userAgent))) {
    return "ios";
  }
  if (/Android/i.test(userAgent)) return "android";
  return "other";
}

/**
 * Safari-Layout für die Installationsanleitung auf dem iPhone.
 * - `menu`: ab iOS 27: Symbol „Seitenmenü“ (drei Striche) in der Adressleiste, darin „Teilen“.
 * - `compact`: iOS 26 (Standard „Kompakt“): kein Teilen-Symbol in der Leiste, sondern „•••“ neben der
 *   Adressleiste, darin „Teilen“.
 * - `classic`: bis iOS 18 (und ab iOS 26 mit Tab-Layout „Unten“/„Oben“): Teilen-Symbol direkt in der Leiste.
 * Safari meldet ab iOS 26 die Systemversion eingefroren (`OS 18_6`), die echte steht in `Version/26`.
 * Ohne `Version/` (z. B. Chrome auf dem iPhone, der die echte Systemversion meldet) zählt die
 * Systemversion. `OS 18` allein ist mehrdeutig (echt oder eingefroren): `null`, nicht erkennbar.
 */
export type IosLayout = "menu" | "compact" | "classic";

export function iosLayout(userAgent: string): IosLayout | null {
  const safari = /Version\/(\d+)/.exec(userAgent);
  const os = /OS (\d+)_/.exec(userAgent);
  const version = Number((safari ?? os)?.[1] ?? 0);
  if (!version || (!safari && version === 18)) return null;
  return version >= 27 ? "menu" : version >= 26 ? "compact" : "classic";
}

/** Meldet Browser-Fehler von WebAuthn in einfacher Sprache. */
export function passkeyErrorMessage(
  error: { code?: string; message?: string; name?: string } | null,
): string {
  const text = `${error?.code ?? ""} ${error?.name ?? ""} ${error?.message ?? ""}`;
  if (/INVITE_INVALID|ungültig|abgelaufen/i.test(text)) {
    return "Der Einladungslink ist ungültig oder abgelaufen. Bitte im Büro einen neuen Link anfordern.";
  }
  if (/PREVIOUSLY_REGISTERED/i.test(text)) {
    return "Dieses Handy ist schon eingerichtet. Sie können sich direkt anmelden.";
  }
  if (/NotAllowed|AbortError|CANCELLED|ABORTED|abgebrochen/i.test(text)) {
    return "Der Vorgang wurde abgebrochen. Bitte noch einmal versuchen.";
  }
  if (/not supported|NotSupported/i.test(text)) {
    return "Dieser Browser kann keine Passkeys. Bitte den Link in Chrome (Android) oder Safari (iPhone) öffnen.";
  }
  return "Das hat leider nicht geklappt. Bitte noch einmal versuchen oder im Büro melden.";
}
