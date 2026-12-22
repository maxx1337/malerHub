import type { Metadata } from "next";
import { Page } from "@/components/page";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { InviteSetup } from "./invite-setup";

export const metadata: Metadata = {
  title: "Zugang einrichten – MalerHub",
  // Einladungslinks nie in Suchmaschinen oder Vorschauen mit Inhalt.
  robots: { index: false, follow: false },
};

export default function InvitePage() {
  return (
    <Page title="Zugang einrichten" shell={false}>
      <div className={cn(card, "p-5")}>
        <InviteSetup />
      </div>
    </Page>
  );
}
