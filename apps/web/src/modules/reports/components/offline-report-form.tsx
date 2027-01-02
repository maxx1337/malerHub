"use client";
import { useEffect, useState } from "react";
import { LinkButton, Notice } from "@/components/ui";
import type { SiteOption } from "../domain";
import { readOfflineSnapshot } from "../offline-store";
import { PendingReports } from "./pending-reports";
import { ReportForm } from "./report-form";

type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | {
      kind: "ready";
      ownerId: string;
      firstName: string;
      sites: SiteOption[];
      stale: boolean;
      planCurrent: boolean;
    };

/**
 * Erfassung ohne Netz (ADR 0026): liest nur die lokal gespeicherten Daten, nie den Server.
 * Gesendet wird über die Outbox unter der Person, die zuletzt online die Meldungen geöffnet hat.
 */
export function OfflineReportForm({ voice = false }: { voice?: boolean }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    readOfflineSnapshot()
      .then((snapshot) => setState(snapshot ? { kind: "ready", ...snapshot } : { kind: "missing" }))
      .catch(() => setState({ kind: "missing" }));
  }, []);

  if (state.kind === "loading") return <p className="text-lg">Wird geladen …</p>;
  if (state.kind === "missing") {
    return (
      <>
        <Notice>
          Auf diesem Handy fehlen noch die Daten für Meldungen ohne Netz. Bitte einmal mit Netz anmelden und
          „Meldungen“ öffnen.
        </Notice>
        <LinkButton href="/meldungen">Zu den Meldungen</LinkButton>
      </>
    );
  }
  return (
    <>
      <Notice>
        Wird gesendet als <strong>{state.firstName || "unbekannt"}</strong>. Nicht Sie? Bitte mit Netz
        abmelden und selbst anmelden.
      </Notice>
      {state.stale && (
        <Notice>
          Die Baustellenliste ist älter als 14 Tage und wird nicht mehr angezeigt. Bitte die App einmal mit
          Netz öffnen.
        </Notice>
      )}
      <ReportForm
        ownerId={state.ownerId}
        sites={state.sites}
        planCurrent={state.planCurrent}
        refreshOnArrival={false}
        voice={voice}
      />
      <PendingReports ownerId={state.ownerId} sites={state.sites} />
      <LinkButton href="/meldungen" variant="secondary">
        Meine Meldungen
      </LinkButton>
    </>
  );
}
