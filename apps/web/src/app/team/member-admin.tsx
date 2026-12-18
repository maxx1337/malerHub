"use client";
import { useState, useTransition } from "react";
import { ActionMenu, type ActionMenuItem } from "@/components/action-menu";
import { ConfirmDialog, DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { type ActionResult, changeRoleAction, deleteUserAction, setStatusAction } from "./actions";

const field = "min-h-14 w-full rounded-xl border-2 border-line-strong px-4 text-lg";

type Confirm = { title: string; text: string; label: string; run: () => void };

/**
 * Aktionen zu einer Person: Rolle ändern, sperren/entsperren, löschen. Am Handy als Bottom-Sheet,
 * ab Tablet als Menü (`ActionMenu`); Rückfragen als Dialog statt `window.confirm`.
 */
export function MemberAdmin({
  userId,
  displayName,
  roleKey,
  disabled,
  roles,
  mayDelete,
}: {
  userId: string;
  displayName: string;
  roleKey: string;
  disabled: boolean;
  roles: { key: string; label: string }[];
  mayDelete: boolean;
}) {
  const [role, setRole] = useState(roleKey);
  const [roleOpen, setRoleOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<ActionResult>, success: string) => {
    startTransition(async () => {
      setMessage(null);
      const res = await action();
      setMessage(res.ok ? { tone: "success", text: success } : { tone: "error", text: res.message });
    });
  };

  // Inhalt bleibt beim Schließen stehen, damit der Dialog beim Ausblenden nicht leer wird.
  const ask = (next: Confirm) => {
    setConfirm(next);
    setConfirmOpen(true);
  };

  const items: ActionMenuItem[] = [
    { label: "Rolle ändern", onSelect: () => setRoleOpen(true), disabled: pending },
    disabled
      ? {
          label: "Entsperren",
          disabled: pending,
          onSelect: () =>
            run(() => setStatusAction(userId, false), "Entsperrt. Die Person kann sich wieder anmelden."),
        }
      : {
          label: "Sperren",
          tone: "danger",
          disabled: pending,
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
        },
  ];
  if (disabled && mayDelete) {
    items.push({
      label: "Endgültig löschen",
      tone: "danger",
      disabled: pending,
      onSelect: () =>
        ask({
          title: `${displayName} endgültig löschen?`,
          text: "Das kann nicht rückgängig gemacht werden.",
          label: "Endgültig löschen",
          run: () => run(() => deleteUserAction(userId), "Gelöscht."),
        }),
    });
  }

  return (
    <div className="mt-3 flex flex-col gap-3">
      <ActionMenu label="Weitere Aktionen" title={`Aktionen für ${displayName}`} items={items} />
      <DialogSheet open={roleOpen} onOpenChange={setRoleOpen} title={`Rolle von ${displayName}`}>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Rolle</span>
          <select value={role} onChange={(e) => setRole(e.target.value)} className={field}>
            {roles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={pending || role === roleKey}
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
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={confirm?.title ?? ""}
        description={confirm?.text ?? ""}
        confirmLabel={confirm?.label ?? ""}
        danger
        onConfirm={() => confirm?.run()}
      />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
