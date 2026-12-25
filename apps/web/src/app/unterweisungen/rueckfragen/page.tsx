import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { EmptyState } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { AnswerForm } from "@/modules/training/components/entry-actions";
import { SectionNav } from "@/modules/training/components/section-nav";
import { formatDay, MODULE_ID, today } from "@/modules/training/domain";
import { openInquiries } from "@/modules/training/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Rückfragen zu Unterweisungen" };

export default async function InquiriesPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.instruct")) return <NoAccess title="Rückfragen" />;
  await requireModule(ctx, MODULE_ID);
  const inquiries = await openInquiries(db(), ctx);
  return (
    <Page title="Rückfragen" back={{ href: "/unterweisungen", label: "Unterweisungen" }}>
      <LiveRefresh topics={["training"]} />
      <SectionNav ctx={ctx} active="rueckfragen" />
      {inquiries.length === 0 ? (
        <EmptyState title="Keine offene Rückfrage">
          Wer bei einer Unterweisung etwas nicht versteht, kann hier nachfragen.
        </EmptyState>
      ) : (
        <>
          <ul className="flex flex-col gap-4" aria-label="Offene Rückfragen">
            {inquiries.map((q) => (
              <li key={q.id} className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}>
                <div className="flex flex-col gap-1">
                  <p className="text-base text-muted wrap-anywhere">
                    {q.displayName} · {q.title} · {formatDay(today(q.createdAt))}
                  </p>
                  <p className="text-lg whitespace-pre-line wrap-anywhere">{q.body}</p>
                </div>
                <AnswerForm inquiryId={q.id} />
              </li>
            ))}
          </ul>
          <p className="text-base text-muted">
            Die fragende Person bekommt Bescheid. 30 Tage nach der Klärung werden Frage und Antwort gelöscht.
          </p>
        </>
      )}
    </Page>
  );
}
