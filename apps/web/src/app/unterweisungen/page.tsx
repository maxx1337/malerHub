import { ChevronRight, FileDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { EmptyState } from "@/components/ui";
import { cardList, cardRow } from "@/lib/card";
import { cn } from "@/lib/utils";
import { SectionNav } from "@/modules/training/components/section-nav";
import { StateChip } from "@/modules/training/components/state-chip";
import { formatDay, MODULE_ID, today } from "@/modules/training/domain";
import type { TrainingRow } from "@/modules/training/queries";
import { myTrainings } from "@/modules/training/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Unterweisungen" };

const NEXT_STEP = {
  learn: (r: TrainingRow) => `Bis ${formatDay(r.dueOn)} erledigen`,
  talk: () => "Bestanden. Das Gespräch steht noch aus.",
  sign: () => "Bestanden. Jetzt unterschreiben.",
  done: (r: TrainingRow) => `Gültig bis ${formatDay(r.dueOn)}`,
};

/** Eigene Unterweisungen: erst was zu tun ist, dann gültige, darunter die Nachweise. */
export default async function MyTrainingsPage() {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const { rows, records } = await myTrainings(db(), ctx);
  const open = rows.filter((r) => r.state !== "done").sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const done = rows.filter((r) => r.state === "done");

  const list = (items: TrainingRow[], label: string) => (
    <ul className={cardList} aria-label={label}>
      {items.map((r) => (
        <li key={r.assignmentId}>
          <Link href={`/unterweisungen/${r.topicId}`} className={cardRow}>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-lg font-semibold wrap-anywhere">{r.title}</span>
              <span className="text-base text-muted">{NEXT_STEP[r.state](r)}</span>
              <StateChip state={r.state} overdue={r.overdue} />
            </span>
            <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <Page title="Unterweisungen" back={{ href: "/", label: "Start" }}>
      <LiveRefresh topics={["training"]} />
      <SectionNav ctx={ctx} active="meine" />
      {rows.length === 0 && (
        <EmptyState title="Keine Unterweisung zugewiesen">
          Sobald das Büro Ihnen eine Unterweisung zuweist, steht sie hier und unter „Heute“.
        </EmptyState>
      )}
      {open.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="offen">
          <h2 id="offen" className="text-2xl font-bold">
            Zu erledigen
          </h2>
          {list(open, "Zu erledigen")}
        </section>
      )}
      {done.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="gueltig">
          <h2 id="gueltig" className="text-2xl font-bold">
            Erledigt
          </h2>
          {list(done, "Erledigt")}
        </section>
      )}
      {records.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="nachweise">
          <h2 id="nachweise" className="text-2xl font-bold">
            Meine Nachweise
          </h2>
          <ul className={cardList} aria-label="Meine Nachweise">
            {records.map((r) => (
              <li key={r.id}>
                <a href={`/unterweisungen/nachweis/${r.id}`} download className={cardRow}>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-lg font-semibold wrap-anywhere">{r.title}</span>
                    <span className="text-base text-muted">
                      Unterschrieben am {formatDay(today(r.signedAt))}
                    </span>
                    {r.cancelled && <Cancelled />}
                  </span>
                  <span
                    className={cn("flex shrink-0 items-center gap-2 text-base font-semibold text-accent")}
                  >
                    <FileDown aria-hidden="true" className="size-6" />
                    PDF
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

const Cancelled = () => (
  <StatusChip tone="neutral" icon={FileDown}>
    storniert
  </StatusChip>
);
