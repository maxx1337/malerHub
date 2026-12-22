import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "./actions";

/**
 * Server Action mit verständlicher Meldung statt Fehlerseite, wenn die Anfrage selbst scheitert (kein Netz,
 * Server nicht erreichbar). Weiterleitungen von Next (z. B. zur Anmeldung) gehen weiter durch.
 */
export async function safeAction<T>(action: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await action();
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, message: "Das hat nicht geklappt. Bitte Verbindung prüfen und erneut versuchen." };
  }
}
