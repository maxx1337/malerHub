"use client";
import { useEffect, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { discardFailed, outboxCounts, ownPendingCount } from "@/lib/outbox/outbox";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";

interface Counts {
  /** Wartende Einträge der angemeldeten Person. */
  own: number;
  /** Wartende Einträge einer anderen Anmeldung auf diesem Handy. */
  others: number;
  failed: number;
}

const items = (n: number) =>
  n === 1 ? "1 Foto, Meldung oder Aushang" : `${n} Fotos, Meldungen oder Aushänge`;

/**
 * Wartende und fehlgeschlagene Uploads auf diesem Handy. Eigene und fremde wartende Einträge
 * werden getrennt gezählt (ohne Namen). Fremde Einträge, die älter als 30 Tage sind, markiert
 * die Outbox als fehlgeschlagen; dann können sie hier gelöscht werden.
 */
export function OutboxStatus({ ownerId }: { ownerId: string }) {
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    const load = () =>
      void Promise.all([outboxCounts(), ownPendingCount(ownerId)]).then(
        ([all, own]) => setCounts({ own, others: Math.max(0, all.pending - own), failed: all.failed }),
        () => setCounts({ own: 0, others: 0, failed: 0 }),
      );
    load();
    window.addEventListener(OUTBOX_CHANGED, load);
    return () => window.removeEventListener(OUTBOX_CHANGED, load);
  }, [ownerId]);

  if (!counts) return <p>Wird geprüft …</p>;
  if (counts.own === 0 && counts.others === 0 && counts.failed === 0) {
    return <p>Alle Fotos sind hochgeladen.</p>;
  }
  return (
    <>
      {counts.own > 0 && (
        <p>
          Von dieser Anmeldung {counts.own === 1 ? "wartet" : "warten"} {items(counts.own)} auf den Upload.
          Das passiert automatisch, sobald Netz da ist.
        </p>
      )}
      {counts.others > 0 && (
        <p>
          {items(counts.others)} von einer anderen Anmeldung {counts.others === 1 ? "wartet" : "warten"} auf
          diesem Handy. Sie werden gesendet, wenn sich diese Person hier wieder anmeldet. Nach 30 Tagen können
          sie hier gelöscht werden.
        </p>
      )}
      {counts.failed > 0 && (
        <>
          <Notice tone="error">
            {items(counts.failed)} {counts.failed === 1 ? "konnte" : "konnten"} nicht hochgeladen werden.
            Bitte im Büro melden und danach löschen.
          </Notice>
          <Button variant="danger" onClick={() => void discardFailed()}>
            Nicht hochgeladene löschen
          </Button>
        </>
      )}
    </>
  );
}
