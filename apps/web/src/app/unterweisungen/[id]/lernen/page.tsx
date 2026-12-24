import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import * as z from "zod";
import { Page } from "@/components/page";
import { PackagePlayer } from "@/modules/training/components/package-player";
import { MODULE_ID } from "@/modules/training/domain";
import { packageSource } from "@/modules/training/player-source";
import { myTraining } from "@/modules/training/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Lernpaket" };

export default async function LearnPackagePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  const training = z.uuid().safeParse(id).success ? await myTraining(db(), ctx, id) : null;
  if (!training) notFound();
  const { row, version } = training;
  if (!version.package) redirect(`/unterweisungen/${row.topicId}`);
  return (
    <Page title={row.title} back={{ href: `/unterweisungen/${row.topicId}`, label: "Unterweisung" }} wide>
      <PackagePlayer
        src={packageSource(ctx, version.package)}
        title={row.title}
        topicId={row.topicId}
        versionId={version.id}
        ownerId={ctx.userId}
      />
    </Page>
  );
}
