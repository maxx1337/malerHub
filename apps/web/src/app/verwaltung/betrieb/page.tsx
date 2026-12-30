import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { NoAccess, Page } from "@/components/page";
import { toBrand } from "@/lib/brand";
import { loadBranding } from "@/server/branding";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { BrandingForm } from "./branding-form";

export const metadata: Metadata = { title: "Erscheinungsbild" };

export default async function CompanyPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "branding.manage")) return <NoAccess title="Erscheinungsbild" />;
  const { tenantName, branding } = await loadBranding(db(), ctx);
  const brand = toBrand(branding);

  return (
    <Page title="Erscheinungsbild" back={{ href: "/", label: "Start" }}>
      <BrandingForm
        tenantName={tenantName}
        saved={
          branding && {
            displayName: branding.displayName,
            shortName: branding.shortName,
            iconBackground: branding.iconBackground,
            accentColor: branding.accentColor,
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
