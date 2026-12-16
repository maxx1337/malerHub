import type { Metadata } from "next";
import { Page } from "@/components/page";
import { OfflineReportForm } from "@/modules/reports/components/offline-report-form";

export const metadata: Metadata = { title: "Meldung erfassen – MalerHub" };

/**
 * Erfassungsseite für Meldungen ohne Netz (ADR 0026). Statisch: keine Serverdaten, keine
 * Anmeldung auf dem Server, daher darf der Service Worker sie speichern. Daten kommen nur aus
 * IndexedDB; Anmeldung, Modul und Person prüft der Upload-Endpunkt beim Senden.
 */
export const dynamic = "force-static";

export default function NewReportPage() {
  return (
    <Page title="Meldung erfassen" shell={false}>
      <OfflineReportForm />
    </Page>
  );
}
