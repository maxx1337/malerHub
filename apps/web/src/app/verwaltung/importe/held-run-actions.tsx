"use client";
import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { reviewHeldRunAction } from "./actions";

export function HeldRunActions({ runId, label }: { runId: string; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (decision: "release" | "discard", question: string) => {
    if (!window.confirm(question)) return;
    startTransition(async () => {
      setError(null);
      const res = await reviewHeldRunAction(runId, decision);
      if (!res.ok) setError(res.message);
    });
  };
  return (
    <div className="mt-3 flex flex-col gap-3">
      <Button
        disabled={pending}
        onClick={() =>
          decide("release", `Neuen Stand für „${label}“ übernehmen? Der bisherige Stand wird ersetzt.`)
        }
      >
        Neuen Stand übernehmen
      </Button>
      <Button
        variant="danger"
        disabled={pending}
        onClick={() => decide("discard", `Neuen Stand für „${label}“ verwerfen? Der bisherige Stand bleibt.`)}
      >
        Verwerfen, bisherigen Stand behalten
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
