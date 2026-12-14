"use client";
import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { type ActionResult, changeRoleAction, deleteUserAction, setStatusAction } from "./actions";

const field = "min-h-14 w-full rounded-xl border-2 border-neutral-300 px-4 text-lg";

/** Rolle ändern, sperren/entsperren, löschen – aufgeklappt, damit die Liste übersichtlich bleibt. */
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
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<ActionResult>, success: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    startTransition(async () => {
      setMessage(null);
      const res = await action();
      setMessage(res.ok ? { tone: "success", text: success } : { tone: "error", text: res.message });
    });
  };

  return (
    <details className="mt-3 rounded-xl bg-neutral-50 p-3">
      <summary className="min-h-12 cursor-pointer content-center text-lg font-semibold">
        Rolle und Sperre ändern
      </summary>
      <div className="mt-3 flex flex-col gap-3">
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
          variant="secondary"
          disabled={pending || role === roleKey}
          onClick={() => run(() => changeRoleAction(userId, role), "Rolle gespeichert.")}
        >
          Rolle speichern
        </Button>
        {disabled ? (
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(() => setStatusAction(userId, false), "Entsperrt. Die Person kann sich wieder anmelden.")
            }
          >
            Entsperren
          </Button>
        ) : (
          <Button
            variant="danger"
            disabled={pending}
            onClick={() =>
              run(
                () => setStatusAction(userId, true),
                "Gesperrt. Die Person ist auf allen Geräten abgemeldet.",
                `${displayName} sperren? Die Person wird auf allen Geräten abgemeldet.`,
              )
            }
          >
            Sperren
          </Button>
        )}
        {disabled && mayDelete && (
          <Button
            variant="danger"
            disabled={pending}
            onClick={() =>
              run(
                () => deleteUserAction(userId),
                "Gelöscht.",
                `${displayName} endgültig löschen? Das kann nicht rückgängig gemacht werden.`,
              )
            }
          >
            Endgültig löschen
          </Button>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
      </div>
    </details>
  );
}
