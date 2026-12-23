import type { ReactNode } from "react";

/**
 * Gemeinsames Aussehen der Formularfelder (docs/design.md). Keine eigenen Feld-Klassen in Fachseiten
 * (Strukturtest `form.test.ts`).
 */
const fieldBase =
  "w-full border border-line-strong bg-surface focus-visible:outline-3 focus-visible:outline-offset-1 " +
  "focus-visible:outline-accent aria-invalid:border-danger disabled:opacity-60";

/** Eingabe, Auswahl, Textfeld: 56 px hoch. Textfelder brauchen zusätzlich `py-3`. */
export const inputClass = `min-h-14 rounded-xl px-4 text-lg ${fieldBase}`;

/** Dichte Formulare (Team): 48 px. */
export const compactInputClass = `min-h-12 rounded-lg px-3.5 text-base ${fieldBase}`;

export const checkboxClass = "size-6 shrink-0 accent-accent";

/** Beschriftetes Feld mit freiwilligem Hinweis darunter. */
export function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: das Feld kommt als `children` in die Beschriftung
    <label className="flex flex-col gap-1">
      <span className="font-semibold">{label}</span>
      {children}
      {hint && <span className="text-base text-muted">{hint}</span>}
    </label>
  );
}
