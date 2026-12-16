"use client";
import { useEffect } from "react";
import { type OfflineSite, saveOfflineSnapshot } from "../offline-store";

/**
 * Legt beim Online-Aufruf der Meldungen ab, was die Erfassungsseite ohne Netz braucht
 * (ADR 0026): ID und Vorname der Person, aktive Baustellen. Ersetzt jedes Mal alles.
 */
export function OfflineSnapshot({
  ownerId,
  firstName,
  sites,
}: {
  ownerId: string;
  firstName: string;
  sites: OfflineSite[];
}) {
  useEffect(() => {
    // Gerätespeicher gesperrt oder voll: die Seite funktioniert online trotzdem.
    saveOfflineSnapshot({ ownerId, firstName, sites }).catch(() => {});
  }, [ownerId, firstName, sites]);
  return null;
}
