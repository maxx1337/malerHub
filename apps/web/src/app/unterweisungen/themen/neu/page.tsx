import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { NoAccess, Page } from "@/components/page";
import { TopicForm } from "@/modules/training/components/topic-form";
import { MODULE_ID } from "@/modules/training/domain";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Neues Thema" };

export default async function NewTopicPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.manage")) return <NoAccess title="Neues Thema" />;
  await requireModule(ctx, MODULE_ID);
  return (
    <Page title="Neues Thema" back={{ href: "/unterweisungen/themen", label: "Themen" }}>
      <p className="text-lg">Zuerst Name und Regeln. Text, Quiz oder Lernpaket folgen im nächsten Schritt.</p>
      <TopicForm />
    </Page>
  );
}
