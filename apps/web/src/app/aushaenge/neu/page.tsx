import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { NoAccess, Page } from "@/components/page";
import { AnnouncementForm } from "@/modules/announcements/components/announcement-form";
import { berlinDay, MODULE_ID } from "@/modules/announcements/domain";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { createAnnouncementAction, photoUrlAction } from "../actions";

export const metadata: Metadata = { title: "Neuer Aushang" };

export default async function NewAnnouncementPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "announcements.manage")) return <NoAccess title="Neuer Aushang" />;
  await requireModule(ctx, MODULE_ID);
  return (
    <Page title="Neuer Aushang" back={{ href: "/aushaenge", label: "Aushänge" }}>
      <p className="text-base text-muted">
        Alle im Betrieb sehen den Aushang und bekommen eine Benachrichtigung.
      </p>
      <AnnouncementForm
        action={createAnnouncementAction}
        ownerId={ctx.userId}
        photoUrlAction={photoUrlAction}
        submitLabel="Aushang veröffentlichen"
        today={berlinDay()}
      />
    </Page>
  );
}
