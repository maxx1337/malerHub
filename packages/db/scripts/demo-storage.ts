import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { DemoOptions } from "../src/demo";

/**
 * Schreibt Demo-Fotos in den lokalen Fotospeicher der App (wie `apps/web/src/server/storage/local.ts`:
 * `STORAGE_LOCAL_DIR`, relativ zu `apps/web`, Ordner 0700, Dateien 0600).
 * Bei `STORAGE_DRIVER=s3` keine Fotos (Demo-Daten gehören nicht in einen echten Bucket).
 */
export function localPhotoWriter(env: NodeJS.ProcessEnv = process.env): DemoOptions["putPhoto"] {
  if (env.STORAGE_DRIVER === "s3") {
    console.warn("STORAGE_DRIVER=s3: Demo-Daten werden ohne Fotos geladen.");
    return undefined;
  }
  const webDir = fileURLToPath(new URL("../../../apps/web/", import.meta.url));
  const dir = env.STORAGE_LOCAL_DIR || ".storage";
  const root = isAbsolute(dir) ? dir : resolve(webDir, dir);
  return async (key, data) => {
    const file = resolve(root, key);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, data, { mode: 0o600 });
  };
}
