"use client";
import { useState, useTransition } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { inputClass } from "@/components/form";
import { Button, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { setEmployeeLinkAction } from "./actions";
import { safeAction } from "./safe-action";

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
  open,
  onOpenChange,
  compact = false,
}: EmployeeLinkState & {
  userId: string;
  displayName: string;
  /** Von außen gesteuert: in der Liste öffnet am Handy auch das Menü der Person. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Liste: am Handy steht „Zuordnung ändern“ nur im Menü. */
  compact?: boolean;
}) {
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
      <div className={cn("mt-auto group-data-invite/row:mt-0", compact && linkedLabel && "max-md:hidden")}>
        <Button
          size="compact"
          variant="outline"
          className="min-h-12 @desktop:w-auto"
          onClick={() => onOpenChange(true)}
        >
          {linkedLabel ? "Zuordnung ändern" : "WinWorker-Mitarbeiter zuordnen"}
        </Button>
      </div>
      <DialogSheet open={open} onOpenChange={onOpenChange} title={`WinWorker-Mitarbeiter für ${displayName}`}>
        <EmployeeForm
          userId={userId}
          currentId={currentId}
          suggestedId={suggestedId}
          choices={choices}
          onClose={() => onOpenChange(false)}
        />
      </DialogSheet>
    </>
  );
}

/** Inhalt des Dialogs: wird bei jedem Öffnen neu aufgebaut und beginnt so mit dem aktuellen Stand. */
function EmployeeForm({
  userId,
  currentId,
  suggestedId,
  choices,
  onClose,
}: Pick<EmployeeLinkState, "currentId" | "suggestedId" | "choices"> & {
  userId: string;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(currentId ?? suggestedId ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (employeeExternalId: string | null) => {
    startTransition(async () => {
      setMessage(null);
      const res = await safeAction(() => setEmployeeLinkAction(userId, employeeExternalId));
      if (res.ok) onClose();
      else setMessage(res.message);
    });
  };

  return (
    <>
      <p className="text-base text-muted">
        Damit sieht die Person ihre Baustellen und die Adresse zur Navigation. Der Vorschlag beruht nur auf
        gleichem Namen und wird erst mit „Speichern“ übernommen.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Mitarbeiter</span>
        <select value={selected} onChange={(e) => setSelected(e.target.value)} className={inputClass}>
          <option value="">Bitte wählen</option>
          {choices.map((c) => (
            <option key={c.externalId} value={c.externalId} disabled={c.taken && c.externalId !== currentId}>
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
      <Button variant="secondary" onClick={onClose}>
        Abbrechen
      </Button>
    </>
  );
}
