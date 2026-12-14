import "server-only";
import { serverEnv } from "../env";
import { createLocalStorage } from "./local";
import { createS3Storage } from "./s3";
import { deriveUrlKey } from "./signed-url";
import type { FileStorage } from "./types";

let storage: FileStorage | undefined;

/** Fotospeicher der App (gewählt über `STORAGE_DRIVER`). */
export function fileStorage(): FileStorage {
  if (storage) return storage;
  const env = serverEnv();
  if (env.STORAGE_DRIVER === "s3") {
    storage = createS3Storage({
      endpoint: env.S3_ENDPOINT ?? "",
      region: env.S3_REGION,
      bucket: env.S3_BUCKET ?? "",
      accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
    });
  } else {
    storage = createLocalStorage(env.STORAGE_LOCAL_DIR);
  }
  return storage;
}

let urlKey: Buffer | undefined;
/** Schlüssel für signierte Datei-URLs (abgeleitet aus BETTER_AUTH_SECRET). */
export function signedUrlKey(): Buffer {
  urlKey ??= deriveUrlKey(serverEnv().BETTER_AUTH_SECRET);
  return urlKey;
}
