"use client";
import { authClient } from "@malerhub/auth/client";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { forgetLists } from "@/components/list-memory";
import { Button, Notice } from "@/components/ui";
import { applyBadge } from "@/lib/badge";
import { unsubscribeThisDevice } from "@/lib/pwa";
import { clearOfflineSnapshot } from "@/modules/reports/offline-store";
import { forgetProgress } from "@/modules/training/components/progress-memory";

/**
 * Abmelden räumt das Handy auf: Push-Abo dieses Geräts, die Daten für Meldungen ohne Netz
 * (ADR 0026) und bewusst alle wartenden Fotos, Meldungen und Aushänge werden gelöscht, auch die anderer
 * Anmeldungen (Datensparsamkeit, z. B. vor Weitergabe eines Firmenhandys).
 * Liegt noch etwas, wird vorher gewarnt.
 */
export function SignOutButton() {
  const router = useRouter();
  const [pendingPhotos, setPendingPhotos] = useState(0);

  async function signOut(force: boolean) {
    // Gerätespeicher darf das Abmelden nie verhindern (z. B. IndexedDB gesperrt).
    const outbox = await import("@/lib/outbox/outbox").catch(() => undefined);
    if (!force) {
      const counts = await outbox?.outboxCounts().catch(() => undefined);
      const waiting = counts ? counts.pending + counts.failed : 0;
      if (waiting > 0) {
        setPendingPhotos(waiting);
        return;
      }
    }
    await Promise.all([
      unsubscribeThisDevice().catch(() => {}),
      outbox?.clearOutbox().catch(() => {}),
      clearOfflineSnapshot().catch(() => {}),
      applyBadge(0),
    ]);
    // Gemerkte Suchbegriffe (auch Straßen) gehören nicht zur nächsten Anmeldung.
    forgetLists();
    forgetProgress();
    await authClient.signOut();
    router.replace("/anmelden");
    router.refresh();
  }

  if (pendingPhotos > 0) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="error">
          Auf diesem Handy {pendingPhotos === 1 ? "ist" : "sind"} noch{" "}
          {pendingPhotos === 1
            ? "1 Foto, Meldung oder Aushang"
            : `${pendingPhotos} Fotos, Meldungen oder Aushänge`}{" "}
          nicht hochgeladen, auch von anderen Anmeldungen. Beim Abmelden werden alle gelöscht. Besser erst
          warten, bis wieder Netz da ist.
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
      <LogOut aria-hidden="true" className="size-5" />
      Abmelden
    </Button>
  );
}
