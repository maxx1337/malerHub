import type { Metadata } from "next";
import { LinkButton, Notice, Page } from "@/components/ui";

export const metadata: Metadata = { title: "Keine Verbindung – MalerHub" };

/**
 * Wird vom Service Worker angezeigt, wenn eine Seite ohne Netz nicht geladen werden kann.
 * Statisch und ohne Personendaten, damit sie gefahrlos im Gerät zwischengespeichert werden kann.
 */
export default function OfflinePage() {
  return (
    <Page title="Keine Verbindung">
      <p className="text-xl">Ihr Handy ist gerade nicht mit dem Internet verbunden.</p>
      <Notice>
        Bereits aufgenommene Fotos bleiben auf dem Handy gespeichert und werden automatisch hochgeladen,
        sobald wieder Netz da ist.
      </Notice>
      {/* Bewusst ein normaler Link: lädt die Seite neu, sobald wieder Netz da ist. */}
      <LinkButton href="/">Erneut versuchen</LinkButton>
    </Page>
  );
}
