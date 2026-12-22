"use client";
import { useState, useTransition } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { setEmployeeLinkAction } from "./actions";
import { safeAction } from "./safe-action";

const field = "min-h-14 w-full rounded-xl border-2 border-line-strong px-4 text-lg";

export interface EmployeeChoice {
  externalId: string;
  label: string;
  /** Schon einer anderen Person zugeordnet (nicht wählbar). */
  taken: boolean;
}

/** Stand der Zuordnung einer Person. */
export interface EmployeeLinkState {
  /** Anzeigename des zugeordneten Mitarbeiters, sonst `null`. */
  linkedLabel: string | null;
  currentId: string | null;
  suggestedId: string | null;
  choices: EmployeeChoice[];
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
}: EmployeeLinkState & { userId: string; displayName: string }) {
  const preselected = currentId ?? suggestedId ?? "";
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(preselected);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (employeeExternalId: string | null) => {
    startTransition(async () => {
      setMessage(null);
      const res = await safeAction(() => setEmployeeLinkAction(userId, employeeExternalId));
      if (res.ok) setOpen(false);
      else setMessage(res.message);
    });
  };

  return (
    <>
      <div className="text-base leading-snug">
        <p className="text-muted">
          {linkedLabel ? (
            <>
              Zugeordnet: <span className="font-semibold text-fg">{linkedLabel}</span>
            </>
          ) : (
            "Keinem WinWorker-Mitarbeiter zugeordnet"
          )}
        </p>
        {!linkedLabel && suggestedId && <p className="mt-1 font-semibold text-accent">Vorschlag vorhanden</p>}
      </div>
      {/* Knöpfe beider Bereiche unten bündig, außer der lange Einladungsblock steht daneben. */}
      <div className="mt-auto group-data-invite/row:mt-0">
        <Button
          size="compact"
          variant="outline"
          className="min-h-12 @desktop:w-auto"
          onClick={() => {
            // Immer mit dem aktuellen Stand beginnen (Zuordnung kann sich seit dem Laden geändert haben).
            setSelected(preselected);
            setMessage(null);
            setOpen(true);
          }}
        >
          {linkedLabel ? "Zuordnung ändern" : "WinWorker-Mitarbeiter zuordnen"}
        </Button>
      </div>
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
          busy={pending}
          disabled={selected === "" || selected === currentId}
          onClick={() => save(selected)}
        >
          {pending ? "Wird gespeichert …" : "Speichern"}
        </Button>
        {currentId && (
          <Button variant="secondary" busy={pending} onClick={() => save(null)}>
            Zuordnung entfernen
          </Button>
        )}
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Abbrechen
        </Button>
      </DialogSheet>
    </>
  );
}
