"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { archiveTopicAction, deleteTopicAction, startDraftAction } from "@/app/unterweisungen/actions";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { useAction } from "./use-action";

export function StartDraftButton({ topicId }: { topicId: string }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="secondary"
        busy={pending}
        onClick={() =>
          run(
            () => startDraftAction(topicId),
            () => router.refresh(),
          )
        }
      >
        Inhalt überarbeiten
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

export function TopicMenu({
  topicId,
  title,
  archived,
}: {
  topicId: string;
  title: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState<"archive" | "delete" | null>(null);
  const { run, pending, error } = useAction();
  const archive = (value: boolean) =>
    run(
      () => archiveTopicAction(topicId, value),
      () => router.refresh(),
    );
  return (
    <div className="flex flex-col gap-3">
      <ActionMenu
        label="Aktionen"
        title={`Aktionen für ${title}`}
        busy={pending}
        items={[
          archived
            ? { label: "Wieder verwenden", onSelect: () => archive(false) }
            : { label: "Archivieren", onSelect: () => setAsking("archive") },
          { label: "Löschen", tone: "danger", separated: true, onSelect: () => setAsking("delete") },
        ]}
      />
      {error && <Notice tone="error">{error}</Notice>}
      <ConfirmDialog
        open={asking === "archive"}
        onOpenChange={() => setAsking(null)}
        title="Thema archivieren?"
        description="Niemand muss das Thema mehr lernen. Nachweise bleiben erhalten, und Sie können es später wieder verwenden."
        confirmLabel="Archivieren"
        onConfirm={() => archive(true)}
      />
      <ConfirmDialog
        open={asking === "delete"}
        onOpenChange={() => setAsking(null)}
        title="Thema löschen?"
        description="Inhalt und Zuweisungen werden endgültig gelöscht. Das geht nur, solange es keine Nachweise gibt."
        confirmLabel="Löschen"
        danger
        onConfirm={() => run(() => deleteTopicAction(topicId))}
      />
    </div>
  );
}
