"use client";
import { useCallback, useState, useTransition } from "react";
import type { Outcome } from "@/lib/result";

export const OFFLINE_MESSAGE = "Keine Verbindung. Bitte noch einmal versuchen, wenn Netz da ist.";

/** Server Action ohne Formular aufrufen: läuft gerade, Fehlermeldung, Netzfehler abgefangen. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = useCallback(<T extends Outcome>(action: () => Promise<T>, onOk?: (result: T) => void) => {
    setError(null);
    startTransition(async () => {
      let result: T | undefined;
      try {
        result = await action();
      } catch (e) {
        // Weiterleitungen von Next (`redirect`) sind keine Fehler. Ohne Netz wirft `fetch` einen TypeError.
        if (!(e instanceof TypeError)) throw e;
        setError(OFFLINE_MESSAGE);
        return;
      }
      // Bei einer Weiterleitung gibt es kein Ergebnis.
      if (!result) return;
      if (result.ok) onOk?.(result);
      else setError(result.message);
    });
  }, []);
  return { run, pending, error, setError };
}
