"use client";
import { useState, useTransition } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { setEmployeeLinkAction } from "./actions";

const field = "min-h-14 w-full rounded-xl border-2 border-line-strong px-4 text-lg";

export interface EmployeeChoice {
  externalId: string;
  label: string;
  /** Schon einer anderen Person zugeordnet (nicht wählbar). */
  taken: boolean;
}

/**
 * Zuordnung „WinWorker-Mitarbeiter“ einer Person (Admin, Büro). Zeigt den Stand und öffnet eine Auswahl.
 * Ein Vorschlag per Namensgleichheit ist nur vorausgewählt, nie automatisch gespeichert.
 */
export function MemberEmployee({
  userId,
  displayName,
  linkedLabel,
  currentId,
  suggestedId,
  choices,
}: {
  userId: string;
  displayName: string;
  /** Anzeigename des zugeordneten Mitarbeiters, sonst `null`. */
  linkedLabel: string | null;
  currentId: string | null;
  suggestedId: string | null;
  choices: EmployeeChoice[];
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(currentId ?? suggestedId ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (employeeExternalId: string | null) => {
    startTransition(async () => {
      setMessage(null);
      const res = await setEmployeeLinkAction(userId, employeeExternalId);
      if (res.ok) setOpen(false);
      else setMessage(res.message);
    });
  };

  return (
    <div className="mt-3 flex flex-col gap-2">
      <p className="text-base text-muted">
        {linkedLabel ? `WinWorker: ${linkedLabel}` : "Keinem WinWorker-Mitarbeiter zugeordnet"}
        {!linkedLabel && suggestedId && " · Vorschlag vorhanden"}
      </p>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {linkedLabel ? "Zuordnung ändern" : "WinWorker-Mitarbeiter zuordnen"}
      </Button>
      <DialogSheet open={open} onOpenChange={setOpen} title={`WinWorker-Mitarbeiter für ${displayName}`}>
        <p className="text-base text-muted">
          Damit sieht die Person ihre Baustellen und die Adresse zur Navigation. Der Vorschlag beruht nur auf
          gleichem Namen und wird erst mit „Speichern“ übernommen.
        </p>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Mitarbeiter</span>
          <select value={selected} onChange={(e) => setSelected(e.target.value)} className={field}>
            <option value="">Bitte wählen</option>
            {choices.map((c) => (
              <option
                key={c.externalId}
                value={c.externalId}
                disabled={c.taken && c.externalId !== currentId}
              >
                {c.label}
                {c.taken && c.externalId !== currentId ? " (schon zugeordnet)" : ""}
                {c.externalId === suggestedId && !currentId ? " (Vorschlag)" : ""}
              </option>
            ))}
          </select>
        </label>
        {message && <Notice tone="error">{message}</Notice>}
        <Button
          disabled={pending || selected === "" || selected === currentId}
          onClick={() => save(selected)}
        >
          Speichern
        </Button>
        {currentId && (
          <Button variant="secondary" disabled={pending} onClick={() => save(null)}>
            Zuordnung entfernen
          </Button>
        )}
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Abbrechen
        </Button>
      </DialogSheet>
    </div>
  );
}
