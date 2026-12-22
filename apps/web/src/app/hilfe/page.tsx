import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { actionLink, cardList } from "@/lib/card";
import { helpTopicsFor } from "@/modules/help";
import { tenantModules } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Hilfe – MalerHub" };

/** Kurze Anleitungen je Rolle und Modul. Aufklappbar (natives `details`, ohne JavaScript). */
export default async function HelpPage() {
  const { ctx } = await requireUser();
  const topics = helpTopicsFor(ctx, await tenantModules(ctx));
  return (
    <Page title="Hilfe" back={{ href: "/", label: "Start" }}>
      <p className="text-lg">
        Tippen Sie auf eine Frage, um die Antwort zu sehen. Weiter hilft Ihnen das Büro.
      </p>
      <ul aria-label="Hilfethemen" className={cardList}>
        {topics.map((topic) => (
          <li key={topic.id}>
            <details id={topic.id} className="group">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-4 px-4 py-3 text-lg font-semibold hover:bg-surface-2 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">{topic.title}</span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-6 shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="flex max-w-prose flex-col gap-3 px-4 pb-4 text-lg">
                {topic.steps ? (
                  <ol className="flex list-decimal flex-col gap-2 pl-6">
                    {topic.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ol>
                ) : (
                  topic.lines.map((line) => <p key={line}>{line}</p>)
                )}
                {topic.link && (
                  <Link href={topic.link.href} className={actionLink}>
                    {topic.link.label}
                  </Link>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Page>
  );
}
