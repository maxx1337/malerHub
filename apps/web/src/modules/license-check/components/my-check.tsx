"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraCapture } from "@/components/camera-capture";
import { Notice } from "@/components/ui";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";
import { syncStateOf } from "@/lib/outbox/sync-state";
import { type CheckState, formatDay } from "../domain";

type Side = "front" | "back";
const UPLOAD_URL = "/api/fuehrerschein/fotos";
const SIDE_LABEL: Record<Side, string> = { front: "Vorderseite", back: "Rückseite" };

export interface MyCheckProps {
  ownerId: string;
  check: { id: string; state: CheckState; rejectionReason: string | null; sides: Side[] } | null;
  latestApproved: { checkedOn: string; licenseExpiresOn: string | null } | null;
  expiresSoon: boolean;
  /** Server ohne Schlüssel: Fotos werden abgelehnt und bleiben auf dem Handy. */
  uploadsBlocked: boolean;
}

/** Fotos, die noch in der Outbox auf dem Handy liegen (ohne Netz aufgenommen). */
async function pendingSides(checkId: string): Promise<{ side: Side; failed: boolean }[]> {
  const { outboxDb } = await import("@/lib/outbox/outbox");
  const entries = await outboxDb()
    .entries.filter((e) => e.url === UPLOAD_URL && e.fields.checkId === checkId)
    .toArray();
  return entries.map((e) => ({ side: e.fields.side as Side, failed: syncStateOf(e) === "failed" }));
}

/**
 * Eigene Führerscheinkontrolle: Vorder- und Rückseite mit der Kamera aufnehmen (keine Galerie).
 * Fotos gehen über die Outbox – ohne Netz werden sie später automatisch gesendet.
 */
export function MyCheck({ ownerId, check, latestApproved, expiresSoon, uploadsBlocked }: MyCheckProps) {
  const router = useRouter();
  const [pending, setPending] = useState<{ side: Side; failed: boolean }[]>([]);
  const lastCount = useRef(0);
  const checkId = check?.id;

  const refreshPending = useCallback(async () => {
    if (!checkId) return;
    const next = await pendingSides(checkId);
    // Ein Foto ist angekommen: Stand vom Server holen.
    if (next.length < lastCount.current) router.refresh();
    lastCount.current = next.length;
    setPending(next);
  }, [checkId, router]);

  useEffect(() => {
    void refreshPending();
    window.addEventListener(OUTBOX_CHANGED, refreshPending);
    return () => window.removeEventListener(OUTBOX_CHANGED, refreshPending);
  }, [refreshPending]);

  const expiryNotice = expiresSoon && latestApproved?.licenseExpiresOn && (
    <Notice tone="error">
      Ihr Führerschein läuft am {formatDay(latestApproved.licenseExpiresOn)} ab. Bitte melden Sie sich im
      Büro.
    </Notice>
  );

  if (!check) {
    return (
      <>
        <Notice tone="success">
          Alles erledigt.
          {latestApproved && ` Zuletzt geprüft am ${formatDay(latestApproved.checkedOn)}.`} Die nächste
          Kontrolle kommt automatisch.
        </Notice>
        {expiryNotice}
      </>
    );
  }

  const done = new Set<Side>([...check.sides, ...pending.filter((p) => !p.failed).map((p) => p.side)]);
  const next = (["front", "back"] as const).find((s) => !done.has(s));

  if (check.state === "submitted") {
    return (
      <>
        <Notice tone="success">Danke! Ihre Fotos sind angekommen. Das Büro prüft sie.</Notice>
        {expiryNotice}
      </>
    );
  }

  return (
    <section className="flex flex-col gap-4" aria-label="Führerschein fotografieren">
      {uploadsBlocked && (
        <Notice tone="error">
          Fotos können gerade nicht angenommen werden. Bitte sagen Sie im Büro Bescheid. Aufgenommene Fotos
          bleiben auf dem Handy und werden später gesendet.
        </Notice>
      )}
      {check.state === "rejected" && check.rejectionReason && (
        <Notice tone="error">
          Die letzten Fotos wurden abgelehnt: „{check.rejectionReason}“. Bitte noch einmal fotografieren.
        </Notice>
      )}
      {check.state === "overdue" && (
        <Notice tone="error">Die Kontrolle ist überfällig. Bitte jetzt fotografieren.</Notice>
      )}
      <p className="text-lg">
        Bitte fotografieren Sie Ihren <strong>Original-Führerschein</strong>: Vorder- und Rückseite. Legen Sie
        ihn auf einen hellen Tisch, alles muss gut lesbar sein.
      </p>
      <ol className="flex flex-col gap-2 text-lg">
        {(["front", "back"] as const).map((side) => (
          <li
            key={side}
            className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl border border-line bg-surface p-4"
          >
            <span className="font-semibold">{SIDE_LABEL[side]}</span>
            <span>
              {check.sides.includes(side)
                ? "✓ angekommen"
                : pending.some((p) => p.side === side && !p.failed)
                  ? "auf dem Handy, wird gesendet"
                  : pending.some((p) => p.side === side)
                    ? "nicht gesendet, bitte noch einmal fotografieren"
                    : "fehlt"}
            </span>
          </li>
        ))}
      </ol>
      {next ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-2xl font-bold">{SIDE_LABEL[next]} fotografieren</h2>
          <CameraCapture
            key={next}
            confirmLabel={`${SIDE_LABEL[next]} verwenden`}
            onCapture={async (photo) => {
              const { enqueueUpload } = await import("@/lib/outbox/outbox");
              await enqueueUpload({
                ownerId,
                url: UPLOAD_URL,
                file: photo,
                fileName: `${next}.jpg`,
                fields: { checkId: check.id, side: next },
              });
              await refreshPending();
            }}
          />
        </div>
      ) : (
        <Notice>Beide Fotos sind aufgenommen. Sie werden gesendet, sobald Netz da ist.</Notice>
      )}
      {expiryNotice}
    </section>
  );
}
