/** Grobe Plattform-Erkennung nur für passende Hilfetexte (wird nicht gespeichert). */
export type Platform = "ios" | "android" | "other";

export function detectPlatform(userAgent: string): Platform {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && /Mobile/i.test(userAgent))) {
    return "ios";
  }
  if (/Android/i.test(userAgent)) return "android";
  return "other";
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
