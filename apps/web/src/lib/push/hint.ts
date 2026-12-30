/**
 * Hinweis „Benachrichtigungen einschalten“ auf der Startseite: Wann als Dialog, wann als Karte?
 * Reine Regeln, damit testbar. Die Antwort liegt nur auf diesem Gerät, je Person (nie auf dem Server).
 */

/** `later`: „Später“ getippt, die Karte bleibt. `hidden`: ausgeblendet oder bewusst ausgeschaltet. */
export type PushHintAnswer = "later" | "hidden" | null;
export type PushHint = "dialog" | "card" | null;

/** `askable`: Gerät kann Push, ist nicht blockiert und hat noch kein Abo. */
export function pushHintFor(askable: boolean, answer: PushHintAnswer): PushHint {
  if (!askable || answer === "hidden") return null;
  return answer === "later" ? "card" : "dialog";
}

const keyOf = (ownerId: string) => `malerhub-push-hinweis:${ownerId}`;

export function readPushHintAnswer(ownerId: string): PushHintAnswer {
  try {
    const value = localStorage.getItem(keyOf(ownerId));
    return value === "later" || value === "hidden" ? value : null;
  } catch {
    // Speicher gesperrt: „Später“ ließe sich nicht merken, also nie den Dialog bei jedem Öffnen zeigen.
    return "later";
  }
}

/** `null` vergisst die Antwort (nach dem Einschalten). */
export function savePushHintAnswer(ownerId: string, answer: PushHintAnswer): void {
  try {
    if (answer) localStorage.setItem(keyOf(ownerId), answer);
    else localStorage.removeItem(keyOf(ownerId));
  } catch {
    // Ohne Speicher gilt die Antwort nur bis zum nächsten Öffnen.
  }
}
