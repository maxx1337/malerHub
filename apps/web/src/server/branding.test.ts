import { ForbiddenError, findPublicBranding } from "@malerhub/auth";
import { auditLog } from "@malerhub/db";
import { createTestDatabase, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toBrand } from "@/lib/brand";
import { withBrandIcon } from "@/modules/job-push";
import { brandingInput, brandingKey, loadBranding, loadLetterhead, saveBranding } from "./branding";
import { BrandingImageError, iconSource, renderIcons } from "./branding-images";
import type { PushSender } from "./push-delivery";
import { createMemoryStorage } from "./storage/types";

let t: TestDatabase;
const admin = seedContext("aAdmin");
const storage = createMemoryStorage();
const crop = { zoom: 1, x: 0.5, y: 0.5 };
const input = brandingInput.parse({
  displayName: " Farbkiebitz Malerbetrieb ",
  shortName: "Farbkiebitz",
  iconBackground: "#FFFFFF",
  accentColor: "#0033CC",
  address: "",
  phone: "030 23125 418",
  email: "",
});

const image = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();

const pixel = async (data: Uint8Array | undefined) => {
  const { data: raw } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
  return [...raw.subarray(0, 3)];
};

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

describe("Erscheinungsbild", () => {
  it("erzeugt alle Größen deckend auf der Hintergrundfarbe", async () => {
    const icons = await renderIcons(await iconSource(await image(600, 900), crop), "#ff0000");
    for (const [file, data] of Object.entries(icons)) {
      const meta = await sharp(data).metadata();
      expect([file, meta.width, meta.hasAlpha]).toEqual([file, Number(file.match(/\d+/)?.[0]), false]);
    }
    expect(await pixel(icons["apple-180.png"])).toEqual([255, 0, 0]);
  });

  it("weist zu kleine Bilder und SVG ab", async () => {
    await expect(iconSource(await image(511, 900), crop)).rejects.toMatchObject({ problem: "too_small" });
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"/>',
    );
    await expect(iconSource(svg, crop)).rejects.toMatchObject({ problem: "format" });
  });

  it("speichert Namen und Bilder, neue Farbe rechnet die Icons neu und löscht die alten", async () => {
    await saveBranding(t.app, storage, admin, input, {
      icon: { data: await image(512, 512), crop },
      logo: await image(1600, 400),
    });
    const first = (await loadBranding(t.app, admin)).branding;
    expect(first).toMatchObject({
      displayName: "Farbkiebitz Malerbetrieb",
      phone: "030 23125 418",
      accentColor: "#0033cc",
      email: null,
      logoWidth: 800,
      logoHeight: 200,
    });
    expect(storage.files.size).toBe(8);
    expect(toBrand(first).icons?.["icon-192.png"]).toContain(first?.publicId);

    await saveBranding(t.app, storage, admin, { ...input, iconBackground: "#00ff00" });
    const second = (await loadBranding(t.app, admin)).branding;
    expect(second?.iconVersion).not.toBe(first?.iconVersion);
    expect(second?.logoVersion).toBe(first?.logoVersion);
    expect(storage.files.size).toBe(8);
    const key = brandingKey(admin.tenantId, second?.iconVersion ?? "", "icon-192.png");
    expect(await pixel(storage.files.get(key)?.data)).toEqual([0, 255, 0]);
  });

  it("zurücksetzen entfernt Namen und Bilder, Kontaktdaten bleiben", async () => {
    await saveBranding(t.app, storage, admin, input, {}, { reset: true });
    const { branding } = await loadBranding(t.app, admin);
    expect(branding).toMatchObject({
      displayName: null,
      accentColor: null,
      iconVersion: null,
      phone: "030 23125 418",
    });
    expect(storage.files.size).toBe(0);
    expect(toBrand(branding)).toMatchObject({ name: "MalerHub", icons: null, custom: false });
  });

  it("Farbe allein zurücksetzen lässt Namen stehen; Standardfarbe wird nicht gespeichert", async () => {
    await saveBranding(t.app, storage, admin, input);
    const accent = (value: string) => brandingInput.shape.accentColor.parse(value);
    for (const value of ["", "#A13E25"]) {
      await saveBranding(t.app, storage, admin, { ...input, accentColor: accent(value) });
      expect((await loadBranding(t.app, admin)).branding).toMatchObject({
        accentColor: null,
        displayName: "Farbkiebitz Malerbetrieb",
      });
      await saveBranding(t.app, storage, admin, input);
    }
    for (const bad of ["rot", "#fff", "#a13e25;}", "url(x)"]) expect(() => accent(bad)).toThrow();
    await saveBranding(t.app, storage, admin, input, {}, { reset: true });
  });

  it("jeder Betrieb hat seine eigene Farbe, öffentlich nur die eigene", async () => {
    const other = seedContext("bAdmin");
    await saveBranding(t.app, storage, admin, input);
    expect(await findPublicBranding(t.auth, { tenantId: other.tenantId })).toBeNull();
    await saveBranding(t.app, storage, other, { ...input, accentColor: "#00a651" });
    const color = async (tenantId: string) => (await findPublicBranding(t.auth, { tenantId }))?.accentColor;
    expect([await color(admin.tenantId), await color(other.tenantId)]).toEqual(["#0033cc", "#00a651"]);
    await saveBranding(t.app, storage, other, { ...input, phone: null }, {}, { reset: true });
    await saveBranding(t.app, storage, admin, input, {}, { reset: true });
  });

  it("nur Admin; ein ungültiges Logo lässt keine Dateien zurück; Änderungen stehen im Protokoll", async () => {
    const auditCount = async () =>
      (
        await t.app.withTenant(admin, (tx) =>
          tx.select().from(auditLog).where(eq(auditLog.entityType, "tenant_branding")),
        )
      ).length;
    const before = await auditCount();
    await saveBranding(t.app, storage, admin, input, {}, { reset: true });
    await expect(saveBranding(t.app, storage, seedContext("aOffice"), input)).rejects.toThrow(ForbiddenError);
    await expect(
      saveBranding(t.app, storage, admin, input, {
        icon: { data: await image(512, 512), crop },
        logo: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toThrow(BrandingImageError);
    expect(storage.files.size).toBe(0);
    expect(await auditCount()).toBe(before + 1);
  });
});

describe("Erscheinungsbild in PDF und Benachrichtigungen", () => {
  const sent: (string | undefined)[] = [];
  const push: PushSender = async (subs, message) => {
    sent.push(message.icon);
    return { sent: subs.length, expired: [] };
  };
  const send = async (tenantId: string) =>
    (await withBrandIcon(push, t.jobs, tenantId))([], { title: "T", body: "B", url: "/" });

  it("Briefkopf und Push-Symbol nur beim eigenen Betrieb", async () => {
    await saveBranding(t.app, storage, admin, input, {
      icon: { data: await image(512, 512), crop },
      logo: await image(1600, 400),
    });
    expect(await loadLetterhead(t.app, storage, admin)).toMatchObject({
      name: "Farbkiebitz Malerbetrieb",
      lines: ["030 23125 418"],
      logo: { width: 800, height: 200 },
    });
    expect(await loadLetterhead(t.app, storage, seedContext("bAdmin"))).toBeUndefined();

    await send(admin.tenantId);
    await send(seedContext("bAdmin").tenantId);
    const row = (await loadBranding(t.app, admin)).branding;
    expect(sent).toEqual([`/api/branding/${row?.publicId}/${row?.iconVersion}/icon-192.png`, undefined]);
  });
});
