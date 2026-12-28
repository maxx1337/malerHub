import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { iconSource } from "@/server/branding-images";
import { IMAGE_MAX_BYTES } from "./brand";
import {
  brandingFormData,
  checkIconSize,
  checkImageFile,
  cropRect,
  initialValues,
  maxZoom,
  requiredErrors,
} from "./branding-form";

describe("Vorbelegung", () => {
  it("nimmt ohne gespeicherten Wert den Betriebsnamen, auf 40 Zeichen gekürzt", () => {
    const values = initialValues(null, "Malerbetrieb Mustermann und Söhne GmbH & Co. KG");
    expect(values.displayName).toBe("Malerbetrieb Mustermann und Söhne GmbH &");
    expect(values.shortName).toBe("Malerbetrieb");
    expect(values.iconBackground).toBe("#ffffff");
    expect(values.email).toBe("");
  });

  it("nimmt gespeicherte Werte", () => {
    const values = initialValues({ displayName: "Farbe Nord", shortName: "Nord", phone: "030 1" }, "X");
    expect(values).toMatchObject({ displayName: "Farbe Nord", shortName: "Nord", phone: "030 1" });
  });
});

describe("Prüfung im Browser", () => {
  it("weist Format und Größe ab", () => {
    expect(checkImageFile({ type: "image/svg+xml", size: 10 })).toBe("format");
    expect(checkImageFile({ type: "image/png", size: IMAGE_MAX_BYTES + 1 })).toBe("too_large");
    expect(checkImageFile({ type: "image/webp", size: IMAGE_MAX_BYTES })).toBeNull();
  });

  it("verlangt 512 Pixel je Seite", () => {
    expect(checkIconSize(2000, 511)).toBe("too_small");
    expect(checkIconSize(512, 512)).toBeNull();
  });

  it("verlangt Namen, außer beim Zurücksetzen", () => {
    const values = { ...initialValues(null, "A"), displayName: " ", shortName: "" };
    expect(Object.keys(requiredErrors(values, false))).toEqual(["displayName", "shortName"]);
    expect(requiredErrors(values, true)).toEqual({});
  });
});

describe("Ausschnitt", () => {
  it("schneidet in der Vorschau genau wie der Server", async () => {
    const [width, height] = [901, 640];
    // Verlauf in beide Richtungen: jede Verschiebung um einen Bildpunkt fällt auf.
    const raw = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) raw.set([x % 256, y % 256, (x + y) % 256], (y * width + x) * 3);
    }
    const image = await sharp(raw, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
    for (const crop of [
      { zoom: 1, x: 0.5, y: 0.5 },
      { zoom: 1.7, x: 0.13, y: 0.91 },
      { zoom: maxZoom(width, height), x: 1, y: 0 },
    ]) {
      const { left, top, side } = cropRect(width, height, crop);
      const expected = await sharp(image)
        .extract({ left, top, width: side, height: side })
        .resize(1024, 1024)
        .raw()
        .toBuffer();
      const actual = await sharp(await iconSource(image, crop))
        .raw()
        .toBuffer();
      expect(actual.equals(expected)).toBe(true);
    }
  });
});

describe("Felder für /api/betrieb", () => {
  const values = initialValues(null, "Betrieb");
  const file = new Blob(["x"], { type: "image/png" });

  it("sendet die Akzentfarbe geprüft, leer für den Standard", () => {
    const send = (accentColor: string) =>
      brandingFormData({ values: { ...values, accentColor }, icon: null, logo: null, reset: false }).get(
        "accentColor",
      );
    expect([send("0033CC"), send(" #0033cc "), send("")]).toEqual(["#0033cc", "#0033cc", ""]);
    expect(requiredErrors({ ...values, accentColor: "blau" }, false)).toHaveProperty("accentColor");
    expect(requiredErrors({ ...values, accentColor: "" }, false)).toEqual({});
  });

  it("sendet Datei, Ausschnitt und Entfernen", () => {
    const form = brandingFormData({
      values,
      icon: { file, crop: { zoom: 2, x: 0.25, y: 1 } },
      logo: "remove",
      reset: false,
    });
    expect(form.get("icon")).toBeInstanceOf(Blob);
    expect([form.get("zoom"), form.get("cropX"), form.get("cropY")]).toEqual(["2", "0.25", "1"]);
    expect(form.get("logo")).toBe("remove");
    expect(form.get("reset")).toBeNull();
  });

  it("sendet unveränderte Bilder nicht mit", () => {
    const form = brandingFormData({ values, icon: null, logo: null, reset: false });
    expect(form.has("icon") || form.has("logo")).toBe(false);
    expect(form.get("displayName")).toBe("Betrieb");
  });

  it("sendet beim Zurücksetzen die Kontaktdaten und keine Bilder", () => {
    const form = brandingFormData({
      values: { ...values, phone: "030 1" },
      icon: "remove",
      logo: "remove",
      reset: true,
    });
    expect(form.get("reset")).toBe("1");
    expect(form.get("phone")).toBe("030 1");
    expect(form.has("icon") || form.has("logo")).toBe(false);
  });
});
