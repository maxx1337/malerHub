"use client";
import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";

/** Löschen mit Rückfrage (Handy: Sheet, sonst Dialog). */
export function DeleteAnnouncement({
  action,
}: {
  action: () => Promise<{ ok: false; message: string } | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button variant="danger" busy={pending} onClick={() => setConfirming(true)}>
        Aushang löschen
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Aushang wirklich löschen?"
        description="Das geht nicht rückgängig."
        confirmLabel="Ja, löschen"
        danger
        onConfirm={() => {
          setError(null);
          startTransition(async () => {
            const result = await action();
            if (result && !result.ok) setError(result.message);
          });
        }}
      />
      {error && <Notice tone="error">{error}</Notice>}
    </>
  );
}
