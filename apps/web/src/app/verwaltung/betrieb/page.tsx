import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { NoAccess, Page } from "@/components/page";
import { toBrand } from "@/lib/brand";
import { loadBranding } from "@/server/branding";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { BrandingForm } from "./branding-form";

export const metadata: Metadata = { title: "Betrieb" };

export default async function CompanyPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "branding.manage")) return <NoAccess title="Betrieb" />;
  const { tenantName, branding } = await loadBranding(db(), ctx);
  const brand = toBrand(branding);

  return (
    <Page title="Betrieb" back={{ href: "/", label: "Start" }}>
      <BrandingForm
        tenantName={tenantName}
        saved={
          branding && {
            displayName: branding.displayName,
            shortName: branding.shortName,
            iconBackground: branding.iconBackground,
            address: branding.address,
            phone: branding.phone,
            email: branding.email,
          }
        }
        savedIcon={brand.icons?.["icon-512.png"] ?? null}
        savedLogo={brand.logo?.src ?? null}
      />
    </Page>
  );
}
