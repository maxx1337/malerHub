import { describe, expect, it } from "vitest";
import { DEV_DATA_ENCRYPTION_KEY, openPhoto, sealPhoto } from "./photo-crypto";

const context = {
  dataEncryptionKey: Buffer.alloc(32, 1).toString("base64"),
  tenantId: "11111111-1111-4111-8111-111111111111",
  storageKey: "license-check/t/c/a.jpg",
};
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe("Führerscheinfotos verschlüsseln", () => {
  it("speichert kein JPEG und liefert beim Öffnen das Original", () => {
    const sealed = sealPhoto(jpeg, context);
    expect([...sealed.subarray(0, 3)]).not.toEqual([0xff, 0xd8, 0xff]);
    expect(Buffer.from(sealed).includes(Buffer.from(jpeg))).toBe(false);
    expect([...openPhoto(sealed, context)]).toEqual([...jpeg]);
  });

  it("nimmt je Datei einen neuen IV", () => {
    expect(sealPhoto(jpeg, context)).not.toEqual(sealPhoto(jpeg, context));
  });

  it.each([
    ["falscher Schlüssel", { dataEncryptionKey: DEV_DATA_ENCRYPTION_KEY }],
    ["vertauschte Datei", { storageKey: "license-check/t/c/b.jpg" }],
    ["fremder Betrieb", { tenantId: "22222222-2222-4222-8222-222222222222" }],
  ])("öffnet nicht: %s", (_name, change) => {
    expect(() => openPhoto(sealPhoto(jpeg, context), { ...context, ...change })).toThrow();
  });

  it("lehnt veränderte, gekürzte und unverschlüsselte Daten ab", () => {
    const sealed = Buffer.from(sealPhoto(jpeg, context));
    sealed.writeUInt8(sealed.readUInt8(sealed.length - 1) ^ 1, sealed.length - 1);
    expect(() => openPhoto(sealed, context)).toThrow();
    expect(() => openPhoto(sealed.subarray(0, 20), context)).toThrow();
    expect(() => openPhoto(jpeg, context)).toThrow();
  });

  it("verlangt 32 Byte Schlüssel", () => {
    expect(() => sealPhoto(jpeg, { ...context, dataEncryptionKey: "a2V6" })).toThrow(/32 Byte/);
  });
});
