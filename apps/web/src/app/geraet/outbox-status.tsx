"use client";
import { useEffect, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { discardFailed, outboxCounts } from "@/lib/outbox/outbox";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";

/** Wartende und fehlgeschlagene Uploads auf diesem Handy. */
export function OutboxStatus() {
  const [counts, setCounts] = useState<{ pending: number; failed: number } | null>(null);

  useEffect(() => {
    const load = () => void outboxCounts().then(setCounts, () => setCounts({ pending: 0, failed: 0 }));
    load();
    window.addEventListener(OUTBOX_CHANGED, load);
    return () => window.removeEventListener(OUTBOX_CHANGED, load);
  }, []);

  if (!counts) return <p>Wird geprüft …</p>;
  if (counts.pending === 0 && counts.failed === 0) return <p>Alle Fotos sind hochgeladen.</p>;
  return (
    <>
      {counts.pending > 0 && (
        <p>
          {counts.pending === 1 ? "1 Foto wartet" : `${counts.pending} Fotos warten`} auf den Upload. Das
          passiert automatisch, sobald Netz da ist.
        </p>
      )}
      {counts.failed > 0 && (
        <>
          <Notice tone="error">
            {counts.failed === 1 ? "1 Foto konnte" : `${counts.failed} Fotos konnten`} nicht hochgeladen
            werden. Bitte im Büro melden und danach löschen.
          </Notice>
          <Button variant="danger" onClick={() => void discardFailed()}>
            Nicht hochgeladene Fotos löschen
          </Button>
        </>
      )}
    </>
  );
}
