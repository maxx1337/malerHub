"use client";
import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { reviewHeldRunAction } from "./actions";

type Decision = "release" | "discard";

/**
 * Entscheidung über einen zurückgehaltenen Stand. Übernehmen ersetzt Daten und ist deshalb die gefährliche
 * Aktion, Behalten der sichere Weg.
 */
export function HeldRunActions({
  runId,
  label,
  before,
  after,
}: {
  runId: string;
  label: string;
  /** Einträge bisher; `null` ohne bisherigen Stand. */
  before: number | null;
  after: number;
}) {
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Decision | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (decision: Decision) =>
    startTransition(async () => {
      setError(null);
      const res = await reviewHeldRunAction(runId, decision);
      if (!res.ok) setError(res.message);
    });
  const release = asking === "release";
  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" busy={pending} onClick={() => setAsking("discard")}>
        Verwerfen, bisherigen Stand behalten
      </Button>
      <Button variant="danger" busy={pending} onClick={() => setAsking("release")}>
        Neuen Stand übernehmen
      </Button>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={release ? `Neuen Stand für „${label}“ übernehmen?` : `Neuen Stand für „${label}“ verwerfen?`}
        description={
          release
            ? `Der bisherige Stand wird ersetzt${before === null ? "" : `: ${before} Einträge bisher, ${after} neu`}.`
            : "Der bisherige Stand bleibt."
        }
        confirmLabel={release ? "Übernehmen" : "Verwerfen"}
        danger={release}
        onConfirm={() => asking && decide(asking)}
      />
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
