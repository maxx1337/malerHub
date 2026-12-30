import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_DATA_ENCRYPTION_KEY, sealPhoto } from "@malerhub/shared/photo-crypto";
import type { DemoOptions } from "../src/demo";

/**
 * Schreibt Demo-Fotos in den lokalen Fotospeicher der App (wie `apps/web/src/server/storage/local.ts`:
 * `STORAGE_LOCAL_DIR`, relativ zu `apps/web`, Ordner 0700, Dateien 0600).
 * Bei `STORAGE_DRIVER=s3` keine Fotos (Demo-Daten gehören nicht in einen echten Bucket).
 * Führerscheinfotos werden wie in der App verschlüsselt (Schlüssel `<bereich>/<betrieb>/…`); lokal ohne
 * `DATA_ENCRYPTION_KEY` mit dem Entwicklungsschlüssel, auf einem Server ohne Schlüssel gar nicht.
 */
export function localPhotoWriter(env: NodeJS.ProcessEnv = process.env): DemoOptions["putPhoto"] {
  if (env.STORAGE_DRIVER === "s3") {
    console.warn("STORAGE_DRIVER=s3: Demo-Daten werden ohne Fotos geladen.");
    return undefined;
  }
  const webDir = fileURLToPath(new URL("../../../apps/web/", import.meta.url));
  const dir = env.STORAGE_LOCAL_DIR || ".storage";
  const root = isAbsolute(dir) ? dir : resolve(webDir, dir);
  const dataEncryptionKey =
    env.DATA_ENCRYPTION_KEY || (env.MALERHUB_ENVIRONMENT ? undefined : DEV_DATA_ENCRYPTION_KEY);
  if (!dataEncryptionKey) console.warn("DATA_ENCRYPTION_KEY fehlt: Demo-Daten ohne Führerscheinfotos.");
  return async (key, data) => {
    const [area, tenantId] = key.split("/");
    let stored = data;
    if (area === "license-check") {
      if (!dataEncryptionKey || !tenantId) return;
      stored = sealPhoto(data, { dataEncryptionKey, tenantId, storageKey: key });
    }
    const file = resolve(root, key);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, stored, { mode: 0o600 });
  };
}
