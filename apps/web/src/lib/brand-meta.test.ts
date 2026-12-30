import { describe, expect, it } from "vitest";
import { type BrandSource, toBrand } from "./brand";
import { brandManifest, brandMetadata } from "./brand-meta";

const source: BrandSource = {
  publicId: "0b8f7c1e-1111-4222-8333-944455556666",
  displayName: "Farbkiebitz Malerbetrieb",
  shortName: "Farbkiebitz",
  iconBackground: "#ffffff",
  accentColor: null,
  iconVersion: "v1",
  logoVersion: null,
  logoWidth: null,
  logoHeight: null,
};

describe("Kopfdaten und Manifest", () => {
  it("ohne eigene Werte der MalerHub-Standard", () => {
    const meta = brandMetadata(toBrand(null));
    expect(meta.title).toEqual({ default: "MalerHub", template: "%s – MalerHub" });
    expect(meta.manifest).toBe("/manifest.webmanifest");
    expect(meta.appleWebApp).toMatchObject({ title: "MalerHub" });
    const manifest = brandManifest(toBrand(null));
    expect(manifest).toMatchObject({ id: "/", start_url: "/", name: "MalerHub", short_name: "MalerHub" });
    expect(manifest.icons?.map((i) => i.src)).toEqual([
      "/icons/icon-192.png",
      "/icons/icon-maskable-192.png",
      "/icons/icon-512.png",
      "/icons/icon-maskable-512.png",
    ]);
  });

  it("mit Erscheinungsbild Name, Kurzname und Symbole des Betriebs, id und start_url unverändert", () => {
    const brand = toBrand(source);
    const base = `/api/branding/${source.publicId}/v1`;
    const meta = brandMetadata(brand);
    expect(meta.title).toEqual({
      default: "Farbkiebitz Malerbetrieb",
      template: "%s – Farbkiebitz Malerbetrieb",
    });
    expect(meta.applicationName).toBe("Farbkiebitz Malerbetrieb");
    expect(meta.appleWebApp).toMatchObject({ title: "Farbkiebitz" });
    expect(meta.manifest).toBe(`/manifest.webmanifest?b=${source.publicId}`);
    expect(meta.icons).toMatchObject({
      icon: [{ url: `${base}/favicon-48.png` }],
      apple: [{ url: `${base}/apple-180.png` }],
    });
    const manifest = brandManifest(brand);
    expect(manifest).toMatchObject({ id: "/", start_url: "/", short_name: "Farbkiebitz" });
    expect(manifest.icons?.map((i) => i.src)).toContain(`${base}/maskable-512.png`);
  });
});
