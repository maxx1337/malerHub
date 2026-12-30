import { headers } from "next/headers";
import { InstallGuide } from "@/components/install-guide";
import { Page } from "@/components/page";
import { detectPlatform } from "@/lib/device";
import { currentBrand } from "@/server/brand";
import { vapidPublicKey } from "@/server/push";
import { requireUser } from "@/server/session";
import { SectionCard } from "../konto/section-card";
import { CameraCheck } from "./camera-check";
import { OutboxStatus } from "./outbox-status";
import { PushSettings } from "./push-settings";

/** Einstellungen für dieses Handy: App installieren, Benachrichtigungen, Kamera, wartende Uploads. */
export default async function DevicePage() {
  const user = await requireUser();
  const platform = detectPlatform((await headers()).get("user-agent") ?? "");
  return (
    <Page title="Dieses Handy" back={{ href: "/", label: "Start" }}>
      <SectionCard title="Als App nutzen">
        <InstallGuide platform={platform} brand={await currentBrand()} />
      </SectionCard>
      <SectionCard title="Benachrichtigungen">
        <PushSettings ownerId={user.ctx.userId} vapidPublicKey={vapidPublicKey()} />
      </SectionCard>
      <SectionCard title="Kamera prüfen">
        <CameraCheck />
      </SectionCard>
      <SectionCard title="Uploads">
        <OutboxStatus ownerId={user.ctx.userId} />
      </SectionCard>
    </Page>
  );
}
