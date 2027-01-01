"use client";
import { useState } from "react";
import { ActionMenu, type ActionMenuItem } from "@/components/action-menu";
import { ConfirmDialog, DialogSheet } from "@/components/dialog-sheet";
import { inputClass } from "@/components/form";
import { Button } from "@/components/ui";
import { changeRoleAction, deleteUserAction, resetLoginAction, setStatusAction } from "./actions";
import type { RunAction } from "./member-row";

type Confirm = { title: string; text: string; label: string; run: () => void };

/** Was die angemeldete Person an dieser Person verwalten darf (`null` = nichts). */
export interface MemberManage {
  roles: { key: string; label: string }[];
  mayDelete: boolean;
}

/**
 * Drei-Punkte-Menü einer Person: Rolle ändern, sperren/entsperren, löschen, Zugang zurücksetzen. Am Handy
 * als Bottom-Sheet, ab Tablet als Menü (`ActionMenu`); Rückfragen als Dialog. Ohne erlaubte Aktion kein Knopf.
 */
export function MemberMenu({
  userId,
  displayName,
  roleKey,
  disabled,
  manage,
  mayReset,
  busy,
  run,
  extra = [],
}: {
  userId: string;
  displayName: string;
  roleKey: string;
  disabled: boolean;
  manage: MemberManage | null;
  mayReset: boolean;
  busy: boolean;
  run: RunAction;
  /** Am Handy ins Menü verlegte Aktionen der Zeile, stehen vorne. */
  extra?: ActionMenuItem[];
}) {
  const [role, setRole] = useState(roleKey);
  const [roleOpen, setRoleOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Inhalt bleibt beim Schließen stehen, damit der Dialog beim Ausblenden nicht leer wird.
  const ask = (next: Confirm) => {
    setConfirm(next);
    setConfirmOpen(true);
  };

  const items: ActionMenuItem[] = [...extra];
  if (manage) {
    items.push({
      label: "Rolle ändern",
      disabled: busy,
      onSelect: () => {
        setRole(roleKey);
        setRoleOpen(true);
      },
    });
    if (disabled) {
      items.push({
        label: "Entsperren",
        disabled: busy,
        onSelect: () =>
          run(() => setStatusAction(userId, false), "Entsperrt. Die Person kann sich wieder anmelden."),
      });
    } else {
      items.push({
        label: "Sperren",
        tone: "danger",
        disabled: busy,
        onSelect: () =>
          ask({
            title: `${displayName} sperren?`,
            text: "Die Person wird auf allen Geräten abgemeldet.",
            label: "Sperren",
            run: () =>
              run(
                () => setStatusAction(userId, true),
                "Gesperrt. Die Person ist auf allen Geräten abgemeldet.",
              ),
          }),
      });
    }
    if (disabled && manage.mayDelete) {
      items.push({
        label: "Endgültig löschen",
        tone: "danger",
        disabled: busy,
        onSelect: () =>
          ask({
            title: `${displayName} endgültig löschen?`,
            text: "Das kann nicht rückgängig gemacht werden.",
            label: "Endgültig löschen",
            run: () => run(() => deleteUserAction(userId), "Gelöscht."),
          }),
      });
    }
  }
  if (mayReset) {
    items.push({
      label: "Zugang zurücksetzen (Handy verloren)",
      tone: "danger",
      separated: items.length > 0,
      disabled: busy,
      onSelect: () =>
        ask({
          title: "Zugang zurücksetzen?",
          text: `Der Zugang von ${displayName} wird auf allen Geräten entfernt.`,
          label: "Zugang zurücksetzen",
          run: () =>
            run(
              () => resetLoginAction(userId),
              "Zugang entfernt. Jetzt einen neuen Einladungslink erstellen.",
            ),
        }),
    });
  }
  if (items.length === 0) return null;

  return (
    <>
      <ActionMenu
        iconOnly
        busy={busy}
        label="Weitere Aktionen"
        title={`Weitere Aktionen für ${displayName}`}
        items={items}
      />
      {manage && (
        <DialogSheet open={roleOpen} onOpenChange={setRoleOpen} title={`Rolle von ${displayName}`}>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Rolle</span>
            <select value={role} onChange={(e) => setRole(e.target.value)} className={inputClass}>
              {manage.roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            busy={busy}
            disabled={role === roleKey}
            onClick={() => {
              setRoleOpen(false);
              run(() => changeRoleAction(userId, role), "Rolle gespeichert.");
            }}
          >
            Rolle speichern
          </Button>
          <Button variant="secondary" onClick={() => setRoleOpen(false)}>
            Abbrechen
          </Button>
        </DialogSheet>
      )}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={confirm?.title ?? ""}
        description={confirm?.text ?? ""}
        confirmLabel={confirm?.label ?? ""}
        danger
        onConfirm={() => confirm?.run()}
      />
    </>
  );
}
