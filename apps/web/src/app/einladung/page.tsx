import type { Metadata } from "next";
import { Page } from "@/components/page";
import { InviteSetup } from "./invite-setup";

export const metadata: Metadata = {
  title: "Zugang einrichten – MalerHub",
  // Einladungslinks nie in Suchmaschinen oder Vorschauen mit Inhalt.
  robots: { index: false, follow: false },
};

export default function InvitePage() {
  return (
    <Page title="Zugang einrichten" shell={false}>
      <InviteSetup />
    </Page>
  );
}
