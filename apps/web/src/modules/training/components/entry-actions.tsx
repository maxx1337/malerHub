"use client";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import {
  type ActionState,
  answerInquiryAction,
  cancelRecordAction,
  filePaperAction,
  unassignAction,
  withdrawTalkAction,
} from "@/app/unterweisungen/actions";
import { ActionMenu, type ActionMenuItem } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { Field, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import { downloadFile } from "@/lib/download";
import { cn } from "@/lib/utils";
import { MAX_ANSWER } from "../domain";
import { useAction } from "./use-action";

/** Aktionen zu einer Zeile: Übersicht (Person und Thema) oder einzelner Nachweis (ohne `assignmentId`). */
export function RowActions({
  assignmentId,
  person,
  topic,
  record,
  mayManage,
}: {
  assignmentId?: string;
  person: string;
  topic: string;
  record: { id: string; paperMissing: boolean; cancelled?: boolean } | null;
  mayManage: boolean;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState<"cancel" | "unassign" | null>(null);
  const { run, pending, error } = useAction();
  const refresh = () => router.refresh();
  const items: ActionMenuItem[] = [];
  if (record) {
    items.push({
      label: "Nachweis herunterladen",
      onSelect: () => downloadFile(`/unterweisungen/nachweis/${record.id}`),
    });
  }
  if (mayManage && record?.paperMissing) {
    items.push({
      label: "Papierliste ist abgelegt",
      onSelect: () => run(() => filePaperAction(record.id), refresh),
    });
  }
  if (mayManage) {
    if (assignmentId) {
      items.push({
        label: "Zuweisung aufheben",
        separated: items.length > 0,
        onSelect: () => setAsking("unassign"),
      });
    }
    if (record && !record.cancelled) {
      items.push({ label: "Nachweis stornieren", tone: "danger", onSelect: () => setAsking("cancel") });
    }
  }
  if (items.length === 0) return null;
  return (
    <>
      <ActionMenu
        iconOnly
        label="Aktionen"
        title={`Aktionen für ${person}, ${topic}`}
        items={items}
        busy={pending}
      />
      {error && <Notice tone="error">{error}</Notice>}
      <ConfirmDialog
        open={asking === "cancel"}
        onOpenChange={() => setAsking(null)}
        title="Nachweis stornieren?"
        description={`${person} muss „${topic}“ dann noch einmal machen, wenn kein anderer Nachweis gilt. Der alte Nachweis bleibt als storniert gespeichert.`}
        confirmLabel="Stornieren"
        danger
        onConfirm={() => record && run(() => cancelRecordAction(record.id), refresh)}
      />
      <ConfirmDialog
        open={asking === "unassign"}
        onOpenChange={() => setAsking(null)}
        title="Zuweisung aufheben?"
        description={`${person} muss „${topic}“ nicht mehr machen. Vorhandene Nachweise bleiben unter „Nachweise“ gespeichert.`}
        confirmLabel="Aufheben"
        onConfirm={() => assignmentId && run(() => unassignAction(assignmentId), refresh)}
      />
    </>
  );
}

export function WithdrawTalkButton({ talkId, person }: { talkId: string; person: string }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        size="compact"
        busy={pending}
        aria-label={`Bestätigung für ${person} zurücknehmen`}
        onClick={() =>
          run(
            () => withdrawTalkAction(talkId),
            () => router.refresh(),
          )
        }
      >
        Zurücknehmen
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

export function AnswerForm({ inquiryId }: { inquiryId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    answerInquiryAction.bind(null, inquiryId),
    null,
  );
  return (
    <form action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-3">
      <Field label="Antwort">
        <textarea name="answer" rows={3} maxLength={MAX_ANSWER} className={cn(inputClass, "py-3")} />
      </Field>
      <div className="flex flex-col gap-2 md:flex-row">
        <Button type="submit" name="art" value="antwort" busy={pending}>
          {pending ? "Wird gespeichert …" : "Antworten"}
        </Button>
        <Button type="submit" name="art" value="persoenlich" variant="secondary" busy={pending}>
          Persönlich geklärt
        </Button>
      </div>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
