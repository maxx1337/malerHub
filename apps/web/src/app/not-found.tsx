import type { Metadata } from "next";
import { Page } from "@/components/page";
import { LinkButton } from "@/components/ui";

export const metadata: Metadata = { title: "Seite nicht gefunden – MalerHub" };

/** Unbekannte Adresse oder Eintrag, der nicht (mehr) da ist: immer mit Weg zurück. */
export default function NotFound() {
  return (
    <Page title="Seite nicht gefunden">
      <p className="text-lg">
        Diese Seite gibt es nicht oder nicht mehr. Vielleicht wurde der Eintrag schon erledigt oder gelöscht.
      </p>
      <LinkButton href="/">Zur Startseite</LinkButton>
    </Page>
  );
}
