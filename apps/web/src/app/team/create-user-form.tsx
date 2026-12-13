"use client";
import { useActionState } from "react";
import { Button, Notice } from "@/components/ui";
import { type ActionResult, createUserAction } from "./actions";

const field = "min-h-14 w-full rounded-xl border-2 border-neutral-300 px-4 text-lg";

export function CreateUserForm({ roles }: { roles: { key: string; label: string }[] }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(createUserAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Name</span>
        <input
          name="displayName"
          required
          minLength={2}
          maxLength={100}
          autoComplete="off"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Rolle</span>
        <select name="roleKey" defaultValue="worker" className={field}>
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">E-Mail (freiwillig)</span>
        <input name="email" type="email" autoComplete="off" className={field} />
        <span className="text-base text-neutral-700">
          Nur nötig für die spätere Microsoft-Anmeldung im Büro.
        </span>
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Wird gespeichert …" : "Hinzufügen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && (
        <Notice tone="success">Gespeichert. Jetzt können Sie einen Einladungslink erstellen.</Notice>
      )}
    </form>
  );
}
