"use client";
import { authClient } from "@malerhub/auth/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { unsubscribeThisDevice } from "./geraet/push-settings";

/**
 * Abmelden räumt das Handy auf: Push-Abo dieses Geräts und wartende Fotos werden gelöscht
 * (geteilte Handys). Liegen noch Fotos, wird vorher gewarnt.
 */
export function SignOutButton() {
  const router = useRouter();
  const [pendingPhotos, setPendingPhotos] = useState(0);

  async function signOut(force: boolean) {
    const outbox = await import("@/lib/outbox/outbox");
    const { pending, failed } = await outbox.outboxCounts();
    if (!force && pending + failed > 0) {
      setPendingPhotos(pending + failed);
      return;
    }
    await unsubscribeThisDevice().catch(() => {});
    await outbox.clearOutbox();
    await authClient.signOut();
    router.replace("/anmelden");
    router.refresh();
  }

  if (pendingPhotos > 0) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="error">
          {pendingPhotos === 1 ? "1 Foto ist" : `${pendingPhotos} Fotos sind`} noch nicht hochgeladen. Beim
          Abmelden {pendingPhotos === 1 ? "geht es" : "gehen sie"} verloren. Besser erst warten, bis wieder
          Netz da ist.
        </Notice>
        <Button variant="secondary" onClick={() => setPendingPhotos(0)}>
          Angemeldet bleiben
        </Button>
        <Button variant="danger" onClick={() => signOut(true)}>
          Trotzdem abmelden
        </Button>
      </div>
    );
  }
  return (
    <Button variant="secondary" onClick={() => signOut(false)}>
      Abmelden
    </Button>
  );
}
