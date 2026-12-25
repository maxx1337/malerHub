import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as z from "zod";
import { NoAccess, Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { PackagePlayer } from "@/modules/training/components/package-player";
import { getTopic } from "@/modules/training/content";
import { MODULE_ID } from "@/modules/training/domain";
import { packageSource } from "@/modules/training/player-source";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Lernpaket" };

/** Vorschau für das Büro: Paket des Entwurfs, sonst das veröffentlichte. */
export default async function PackagePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.manage")) return <NoAccess title="Lernpaket" />;
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  const view = z.uuid().safeParse(id).success ? await getTopic(db(), ctx, id) : null;
  const version = view?.draft?.package ? view.draft : view?.published;
  if (!view || !version?.package) notFound();
  return (
    <Page title={version.package.title} back={{ href: `/unterweisungen/themen/${id}`, label: "Thema" }} wide>
      <Notice>
        Vorschau, hier wird nichts gespeichert. Bitte einmal bis zum Ende durchspielen: Erst wenn das Paket
        „abgeschlossen“ meldet, können es auch die zugewiesenen Personen abschließen.
      </Notice>
      <PackagePlayer
        src={packageSource(ctx, version.package)}
        title={version.package.title}
        topicId={id}
        versionId={version.id}
        ownerId={ctx.userId}
        preview
      />
    </Page>
  );
}
