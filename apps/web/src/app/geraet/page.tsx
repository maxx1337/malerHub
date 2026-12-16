import { headers } from "next/headers";
import Link from "next/link";
import { InstallHint } from "@/components/install-hint";
import { Page } from "@/components/page";
import { detectPlatform } from "@/lib/device";
import { vapidPublicKey } from "@/server/push";
import { requireUser } from "@/server/session";
import { CameraCheck } from "./camera-check";
import { OutboxStatus } from "./outbox-status";
import { PushSettings } from "./push-settings";

/** Einstellungen für dieses Handy: App installieren, Benachrichtigungen, Kamera, wartende Uploads. */
export default async function DevicePage() {
  const user = await requireUser();
  const platform = detectPlatform((await headers()).get("user-agent") ?? "");
  return (
    <Page title="Dieses Handy">
      <Link href="/" className="-mt-4 text-lg text-sky-800 underline">
        ← Zurück
      </Link>
      <Section title="Als App nutzen">
        <InstallHint platform={platform} />
        {platform === "other" && <p>Im Browser-Menü „App installieren“ wählen.</p>}
      </Section>
      <Section title="Benachrichtigungen">
        <PushSettings vapidPublicKey={vapidPublicKey()} />
      </Section>
      <Section title="Kamera prüfen">
        <CameraCheck />
      </Section>
      <Section title="Uploads">
        <OutboxStatus ownerId={user.ctx.userId} />
      </Section>
    </Page>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}
