import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Verschlüsselung sensibler Felder (z. B. Entra-Client-Secret) mit AES-256-GCM.
 * Schlüssel: 32 Byte, Base64, nur aus der Umgebung (`DATA_ENCRYPTION_KEY`).
 * Format: `v1.<iv>.<tag>.<ciphertext>` (Base64url).
 */
const VERSION = "v1";

export function parseEncryptionKey(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY muss 32 Byte (Base64) lang sein");
  return key;
}

export function encryptSecret(plain: string, key: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ct].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

/**
 * Entschlüsselt; wirft bei falschem Schlüssel, manipulierten Daten oder falschem
 * Kontext (`aad`, z. B. Mandanten-ID – verhindert Umkopieren zwischen Betrieben).
 */
export function decryptSecret(boxed: string, key: Buffer, aad: string): string {
  const [version, iv, tag, ct] = boxed.split(".");
  if (version !== VERSION || !iv || !tag || !ct) throw new Error("Unbekanntes Format");
  const authTag = Buffer.from(tag, "base64url");
  // Nur volle 16-Byte-Tags akzeptieren (Node nähme sonst auch gekürzte an).
  if (authTag.length !== 16) throw new Error("Ungültiger Tag");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}
