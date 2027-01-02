"use client";
import { useEffect } from "react";
import type { SiteOption } from "../domain";
import { saveOfflineSnapshot } from "../offline-store";

/**
 * Legt beim Online-Aufruf der Meldungen ab, was die Erfassungsseite ohne Netz braucht
 * (ADR 0026): ID und Vorname der Person, aktive Baustellen (eingeplante zuerst). Ersetzt jedes Mal alles.
 */
export function OfflineSnapshot({
  ownerId,
  firstName,
  sites,
}: {
  ownerId: string;
  firstName: string;
  sites: SiteOption[];
}) {
  useEffect(() => {
    // Gerätespeicher gesperrt oder voll: die Seite funktioniert online trotzdem.
    saveOfflineSnapshot({ ownerId, firstName, sites }).catch(() => {});
  }, [ownerId, firstName, sites]);
  return null;
}
