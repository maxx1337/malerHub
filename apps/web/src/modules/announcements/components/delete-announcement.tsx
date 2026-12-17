"use client";
import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";

/** Löschen mit einer Rückfrage (zweiter Tipp), ohne Dialog. */
export function DeleteAnnouncement({
  action,
}: {
  action: () => Promise<{ ok: false; message: string } | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!confirming) {
    return (
      <Button variant="danger" onClick={() => setConfirming(true)}>
        Aushang löschen
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-danger/50 p-4">
      <p className="text-lg font-semibold">Aushang wirklich löschen? Das geht nicht rückgängig.</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          variant="danger"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await action();
              if (result && !result.ok) setError(result.message);
            })
          }
        >
          Ja, löschen
        </Button>
        <Button variant="secondary" onClick={() => setConfirming(false)}>
          Abbrechen
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
