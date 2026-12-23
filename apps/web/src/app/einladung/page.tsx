import type { Metadata } from "next";
import { Page } from "@/components/page";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { currentBrand } from "@/server/brand";
import { InviteBrandHeader, InviteBrandProvider } from "./invite-brand";
import { InviteSetup } from "./invite-setup";

export const metadata: Metadata = {
  title: "Zugang einrichten",
  // Einladungslinks nie in Suchmaschinen oder Vorschauen mit Inhalt.
  robots: { index: false, follow: false },
};

export default async function InvitePage() {
  return (
    <InviteBrandProvider initial={await currentBrand()}>
      <Page title="Zugang einrichten" shell={false} header={<InviteBrandHeader />}>
        <div className={cn(card, "p-5")}>
          <InviteSetup />
        </div>
      </Page>
    </InviteBrandProvider>
  );
}
