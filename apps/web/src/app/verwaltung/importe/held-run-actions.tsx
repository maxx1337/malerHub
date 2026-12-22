"use client";
import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { reviewHeldRunAction } from "./actions";

type Decision = "release" | "discard";

export function HeldRunActions({ runId, label }: { runId: string; label: string }) {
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
    <div className="mt-3 flex flex-col gap-3">
      <Button busy={pending} onClick={() => setAsking("release")}>
        Neuen Stand übernehmen
      </Button>
      <Button variant="danger" busy={pending} onClick={() => setAsking("discard")}>
        Verwerfen, bisherigen Stand behalten
      </Button>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={release ? `Neuen Stand für „${label}“ übernehmen?` : `Neuen Stand für „${label}“ verwerfen?`}
        description={release ? "Der bisherige Stand wird ersetzt." : "Der bisherige Stand bleibt."}
        confirmLabel={release ? "Übernehmen" : "Verwerfen"}
        danger={!release}
        onConfirm={() => asking && decide(asking)}
      />
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
