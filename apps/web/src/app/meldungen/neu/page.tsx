import type { Metadata } from "next";
import { Page } from "@/components/page";
import { OfflineReportForm } from "@/modules/reports/components/offline-report-form";
import { voiceInputEnabled } from "@/server/env";

export const metadata: Metadata = { title: "Neue Meldung" };

/**
 * Erfassungsseite für Meldungen ohne Netz (ADR 0026). Ohne Serverdaten und ohne Anmeldung auf dem
 * Server, daher darf der Service Worker sie speichern. Daten kommen nur aus IndexedDB; Anmeldung,
 * Modul und Person prüft der Upload-Endpunkt beim Senden. Wie alle Seiten wird sie pro Anfrage
 * gerendert (Nonce der CSP, siehe Root-Layout); der Service Worker speichert Antwort samt CSP-Header,
 * der Nonce passt also zur gespeicherten Seite.
 */

export default function NewReportPage() {
  return (
    <Page title="Neue Meldung" back={{ href: "/", label: "Heute" }} shell={false}>
      <OfflineReportForm voice={voiceInputEnabled()} />
    </Page>
  );
}
