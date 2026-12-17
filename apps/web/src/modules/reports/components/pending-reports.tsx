"use client";
import { useEffect, useState } from "react";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";
import { SYNC_LABEL, SYNC_NEXT_STEP } from "@/lib/outbox/sync-state";
import { formatDateTime, KIND_LABEL } from "../domain";
import { type PendingReport, readPendingReports } from "../pending-reports";

/**
 * Eigene Meldungen, die noch auf dem Handy liegen: eine Zeile je Meldung mit Zustand und nächstem
 * Schritt. Ohne Foto in der Liste. Verschwindet, sobald die Meldung im Büro angekommen ist
 * (dann steht sie unter „Meine Meldungen“).
 */
export function PendingReports({
  ownerId,
  sites,
}: {
  ownerId: string;
  sites: { id: string; label: string }[];
}) {
  const [items, setItems] = useState<PendingReport[]>([]);

  useEffect(() => {
    const load = () => void readPendingReports(ownerId).then(setItems, () => setItems([]));
    load();
    window.addEventListener(OUTBOX_CHANGED, load);
    return () => window.removeEventListener(OUTBOX_CHANGED, load);
  }, [ownerId]);

  if (items.length === 0) return null;
  const siteLabel = (id: string | null) => sites.find((s) => s.id === id)?.label;

  return (
    <ul className="flex flex-col gap-3" aria-label="Noch nicht im Büro angekommen">
      {items.map((r) => (
        <li
          key={r.id}
          className={`flex flex-col gap-2 rounded-xl border-2 border-dashed p-4 ${r.state === "failed" ? "border-danger" : "border-line-strong"}`}
        >
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-lg bg-accent-subtle px-2 py-1 text-base font-semibold text-fg">
              {KIND_LABEL[r.kind]}
            </span>
            <span className="text-base text-muted">{formatDateTime(new Date(r.createdAt))}</span>
          </p>
          <p className="text-base font-semibold text-muted">
            {siteLabel(r.siteId) ? `Baustelle ${siteLabel(r.siteId)}` : "Ohne Baustelle"}
          </p>
          <p className="whitespace-pre-line text-lg">{r.text}</p>
          <p className="text-base font-semibold">{SYNC_LABEL[r.state]}</p>
          <p className="text-base">{SYNC_NEXT_STEP[r.state]}</p>
        </li>
      ))}
    </ul>
  );
}
