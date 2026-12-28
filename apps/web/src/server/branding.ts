import { randomUUID } from "node:crypto";
import { authorize } from "@malerhub/auth";
import { type AppDatabase, type TenantContext, tenantBranding, tenants, writeAudit } from "@malerhub/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  DEFAULT_ICON_BACKGROUND,
  DISPLAY_NAME_MAX,
  ICON_FILES,
  LOGO_FILE,
  SHORT_NAME_MAX,
} from "@/lib/brand";
import { DEFAULT_ACCENT } from "@/lib/brand-accent";
import { type Crop, iconSource, renderIcons, renderLogo } from "./branding-images";
import type { Letterhead } from "./report-pdf";
import type { FileStorage } from "./storage/types";

const ICON_SOURCE = "source.png";

export const brandingKey = (tenantId: string, version: string, file: string) =>
  `branding/${tenantId}/${version}/${file}`;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);

export const brandingInput = z.object({
  displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX),
  shortName: z.string().trim().min(1).max(SHORT_NAME_MAX),
  iconBackground: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .transform((value) => value.toLowerCase()),
  /** Leer oder gleich dem Standard: `null`, damit der Betrieb dem Standard weiter folgt. */
  accentColor: z
    .string()
    .regex(/^(#[0-9a-fA-F]{6})?$/)
    .transform((value) => value.toLowerCase())
    .transform((value) => (value === "" || value === DEFAULT_ACCENT ? null : value)),
  address: optionalText(200),
  phone: optionalText(40),
  email: z.union([z.literal(""), z.email().max(120)]).transform((value) => value || null),
});
export type BrandingInput = z.infer<typeof brandingInput>;

export interface BrandingImages {
  icon?: { data: Uint8Array; crop: Crop } | "remove";
  logo?: Uint8Array | "remove";
}

/** Zeile des eigenen Betriebs samt offiziellem Betriebsnamen (Vorbelegung, PDF). */
export async function loadBranding(db: AppDatabase, ctx: TenantContext) {
  return db.withTenant(ctx, async (tx) => {
    const [row] = await tx.select().from(tenantBranding);
    const [tenant] = await tx.select({ name: tenants.name }).from(tenants);
    return { tenantName: tenant?.name ?? "", branding: row ?? null };
  });
}

/** Briefkopf für PDFs; `undefined` ohne Name, Logo und Kontaktdaten (dann PDF ohne Kopf). */
export async function loadLetterhead(
  db: AppDatabase,
  storage: FileStorage,
  ctx: TenantContext,
): Promise<Letterhead | undefined> {
  const { tenantName, branding } = await loadBranding(db, ctx);
  if (!branding) return undefined;
  const { displayName, address, phone, email, logoVersion, logoWidth, logoHeight } = branding;
  const lines = [address, phone, email].filter((line): line is string => Boolean(line));
  const data = logoVersion && (await storage.get(brandingKey(ctx.tenantId, logoVersion, LOGO_FILE)));
  if (!displayName && !data && lines.length === 0) return undefined;
  return {
    name: displayName ?? tenantName,
    lines,
    ...(data && logoWidth && logoHeight && { logo: { data, width: logoWidth, height: logoHeight } }),
  };
}

/**
 * Speichert Namen, Farben, Kontaktdaten und Bilder. `reset` setzt Namen, Farben, Symbol und Logo auf den
 * Standard zurück; die Kontaktdaten aus `input` werden trotzdem gespeichert. Neue Dateien bekommen eine
 * neue Version, die alten werden erst nach dem Speichern gelöscht.
 */
export async function saveBranding(
  db: AppDatabase,
  storage: FileStorage,
  ctx: TenantContext,
  input: BrandingInput,
  images: BrandingImages = {},
  { reset = false }: { reset?: boolean } = {},
): Promise<void> {
  authorize(ctx, "branding.manage");
  const current = (await loadBranding(db, ctx)).branding;
  const background = reset ? DEFAULT_ICON_BACKGROUND : input.iconBackground;
  const written: string[] = [];
  const obsolete: string[] = [];
  const put = async (version: string, file: string, data: Uint8Array) => {
    const key = brandingKey(ctx.tenantId, version, file);
    await storage.put(key, data, "image/png");
    written.push(key);
  };
  const drop = (version: string | null | undefined, files: readonly string[]) => {
    if (version) obsolete.push(...files.map((file) => brandingKey(ctx.tenantId, version, file)));
  };

  try {
    let iconVersion = current?.iconVersion ?? null;
    const icon = reset ? "remove" : images.icon;
    let source: Uint8Array | null = null;
    if (icon && icon !== "remove") source = await iconSource(icon.data, icon.crop);
    else if (!icon && iconVersion && background !== current?.iconBackground) {
      source = await storage.get(brandingKey(ctx.tenantId, iconVersion, ICON_SOURCE));
    }
    if (source || icon === "remove") {
      drop(iconVersion, [...ICON_FILES, ICON_SOURCE]);
      iconVersion = null;
    }
    if (source) {
      iconVersion = randomUUID();
      const files = await renderIcons(source, background);
      await put(iconVersion, ICON_SOURCE, source);
      for (const file of ICON_FILES) await put(iconVersion, file, files[file]);
    }

    let logoVersion = current?.logoVersion ?? null;
    let logoWidth = current?.logoWidth ?? null;
    let logoHeight = current?.logoHeight ?? null;
    const logo = reset ? "remove" : images.logo;
    if (logo) {
      drop(logoVersion, [LOGO_FILE]);
      logoVersion = logoWidth = logoHeight = null;
      if (logo !== "remove") {
        const rendered = await renderLogo(logo);
        logoVersion = randomUUID();
        logoWidth = rendered.width;
        logoHeight = rendered.height;
        await put(logoVersion, LOGO_FILE, rendered.data);
      }
    }

    const values = {
      displayName: reset ? null : input.displayName,
      shortName: reset ? null : input.shortName,
      iconBackground: background,
      accentColor: reset ? null : input.accentColor,
      iconVersion,
      logoVersion,
      logoWidth,
      logoHeight,
      address: input.address,
      phone: input.phone,
      email: input.email,
    };
    await db.withTenant(ctx, async (tx) => {
      await tx
        .insert(tenantBranding)
        .values({ tenantId: ctx.tenantId, ...values })
        .onConflictDoUpdate({ target: tenantBranding.tenantId, set: { ...values, updatedAt: sql`now()` } });
      await writeAudit(tx, {
        action: "update",
        entityType: "tenant_branding",
        entityId: ctx.tenantId,
        details: { reset, icon: Boolean(images.icon), logo: Boolean(images.logo) },
      });
    });
  } catch (error) {
    await Promise.all(written.map((key) => storage.delete(key).catch(() => {})));
    throw error;
  }
  await Promise.all(obsolete.map((key) => storage.delete(key).catch(() => {})));
}
