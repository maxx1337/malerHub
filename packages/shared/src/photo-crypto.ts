import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Verschlüsselung der Führerscheinfotos vor dem Speichern (AES-256-GCM). Nur serverseitig.
 * Der Schlüssel wird aus `DATA_ENCRYPTION_KEY` für diesen einen Zweck abgeleitet (HKDF).
 * AAD = Betriebs-ID und Speicherschlüssel: vertauschte oder fremde Dateien lassen sich nicht öffnen.
 * Format: `MHP1` | IV (12) | Tag (16) | Ciphertext.
 */
const MAGIC = Buffer.from("MHP1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES + TAG_BYTES;

/** Fester Schlüssel für `pnpm dev`, Demo-Daten und E2E (nur erfundene Daten, nie auf einem Server). */
export const DEV_DATA_ENCRYPTION_KEY = Buffer.from("malerhub-nur-fuer-entwicklung-00").toString("base64");

function photoKey(dataEncryptionKey: string): Buffer {
  const key = Buffer.from(dataEncryptionKey, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY muss 32 Byte (Base64) lang sein");
  return Buffer.from(hkdfSync("sha256", key, "", "malerhub:license-photo:v1", 32));
}

const aad = (tenantId: string, storageKey: string) => Buffer.from(`${tenantId}\n${storageKey}`, "utf8");

export interface PhotoContext {
  dataEncryptionKey: string;
  tenantId: string;
  storageKey: string;
}

export function sealPhoto(data: Uint8Array, context: PhotoContext): Uint8Array {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", photoKey(context.dataEncryptionKey), iv);
  cipher.setAAD(aad(context.tenantId, context.storageKey));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted]);
}

/** Wirft bei falschem Schlüssel, falschem Kontext, veränderten oder unverschlüsselten Daten. */
export function openPhoto(sealed: Uint8Array, context: PhotoContext): Uint8Array {
  const buffer = Buffer.from(sealed);
  if (buffer.length < HEADER_BYTES || !buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Unbekanntes Format");
  }
  const iv = buffer.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", photoKey(context.dataEncryptionKey), iv, {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(aad(context.tenantId, context.storageKey));
  decipher.setAuthTag(buffer.subarray(MAGIC.length + IV_BYTES, HEADER_BYTES));
  return Buffer.concat([decipher.update(buffer.subarray(HEADER_BYTES)), decipher.final()]);
}
