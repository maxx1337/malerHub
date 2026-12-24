import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as z from "zod";
import { NoAccess, Page } from "@/components/page";
import { AnnouncementForm } from "@/modules/announcements/components/announcement-form";
import { DeleteAnnouncement } from "@/modules/announcements/components/delete-announcement";
import { berlinDay, MODULE_ID, photoPath } from "@/modules/announcements/domain";
import { getAnnouncement } from "@/modules/announcements/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";
import { deleteAnnouncementAction, photoUrlAction, updateAnnouncementAction } from "../actions";

export const metadata: Metadata = { title: "Aushang bearbeiten" };

export default async function EditAnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "announcements.manage")) return <NoAccess title="Aushang bearbeiten" />;
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const announcement = await getAnnouncement(db(), ctx, id);
  if (!announcement) notFound();
  const { photo } = announcement;
  return (
    <Page title="Aushang bearbeiten" back={{ href: "/aushaenge", label: "Aushänge" }}>
      <p className="text-base text-muted">Änderungen lösen keine neue Benachrichtigung aus.</p>
      <AnnouncementForm
        action={updateAnnouncementAction.bind(null, id)}
        initial={{
          ...announcement,
          photo: photo && { ...photo, thumbUrl: signPath(signedUrlKey(), photoPath(photo.id, "thumb")) },
        }}
        ownerId={ctx.userId}
        photoUrlAction={photoUrlAction}
        submitLabel="Änderungen speichern"
        today={berlinDay()}
      />
      <DeleteAnnouncement action={deleteAnnouncementAction.bind(null, id)} />
    </Page>
  );
}
