import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as z from "zod";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { AssignForm } from "@/modules/training/components/people-forms";
import { addDays, formatDay, intervalLabel, MODULE_ID, today } from "@/modules/training/domain";
import { assignmentData } from "@/modules/training/service";
import { STATE_LABEL } from "@/modules/training/view";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Personen zuweisen" };

export default async function AssignPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.manage")) return <NoAccess title="Personen zuweisen" />;
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  const data = z.uuid().safeParse(id).success ? await assignmentData(db(), ctx, id) : null;
  if (!data) notFound();
  const { topic, people, rows, published } = data;
  const rowOf = new Map(rows.map((r) => [r.userId, r]));
  const day = today();
  return (
    <Page
      title="Personen zuweisen"
      subtitle={topic.title}
      back={{ href: `/unterweisungen/themen/${id}`, label: "Thema" }}
    >
      <LiveRefresh topics={["training"]} />
      {published ? (
        <AssignForm
          topicId={id}
          today={day}
          defaultDue={addDays(day, 14)}
          intervalMonths={topic.intervalMonths}
          people={[...people]
            // Wer noch fehlt, steht oben.
            .sort((a, b) => Number(rowOf.has(a.id)) - Number(rowOf.has(b.id)))
            .map((p) => {
              const row = rowOf.get(p.id);
              return {
                id: p.id,
                name: p.displayName,
                assigned: row !== undefined,
                detail: row
                  ? `${row.overdue ? "überfällig" : STATE_LABEL[row.state]}, Termin ${formatDay(row.dueOn)}, ${intervalLabel(row.intervalMonths)}`
                  : "noch nicht zugewiesen",
              };
            })}
        />
      ) : (
        <Notice tone="warning">Bitte zuerst den Inhalt veröffentlichen, dann Personen zuweisen.</Notice>
      )}
      {rows.length > 0 && (
        <LinkButton
          variant="secondary"
          href={`/unterweisungen/uebersicht?${new URLSearchParams({ q: topic.title })}`}
        >
          Stand in der Übersicht ansehen
        </LinkButton>
      )}
    </Page>
  );
}
