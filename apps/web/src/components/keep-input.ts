import { type FormEvent, startTransition } from "react";

/**
 * Für Formulare mit `useActionState`: selbst absenden statt nur über `action`. React leert Formulare
 * mit `action` nach jeder Antwort, auch nach einem Fehler. `action={…}` bleibt am Formular (ohne
 * JavaScript), dazu `onSubmit={keepInput(action, pending)}`. Nach Erfolg bei Bedarf selbst
 * `form.reset()` aufrufen.
 */
export const keepInput =
  (action: (data: FormData) => void, pending: boolean) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };
