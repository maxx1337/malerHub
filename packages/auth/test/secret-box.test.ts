import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "../src/secret-box";

const key = parseEncryptionKey(randomBytes(32).toString("base64"));

describe("secret-box", () => {
  it("verschlüsselt und entschlüsselt, Klartext nicht sichtbar", () => {
    const boxed = encryptSecret("geheim-123", key, "tenant-a");
    expect(boxed).not.toContain("geheim");
    expect(decryptSecret(boxed, key, "tenant-a")).toBe("geheim-123");
    expect(encryptSecret("geheim-123", key, "tenant-a")).not.toBe(boxed);
  });

  it("scheitert bei falschem Schlüssel, Kontext oder Manipulation", () => {
    const boxed = encryptSecret("geheim", key, "tenant-a");
    expect(() =>
      decryptSecret(boxed, parseEncryptionKey(randomBytes(32).toString("base64")), "tenant-a"),
    ).toThrow();
    expect(() => decryptSecret(boxed, key, "tenant-b")).toThrow();
    const parts = boxed.split(".");
    parts[3] = Buffer.from("anders").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key, "tenant-a")).toThrow();
  });

  it("verlangt einen 32-Byte-Schlüssel", () => {
    expect(() => parseEncryptionKey(randomBytes(16).toString("base64"))).toThrow(/32 Byte/);
  });
});
