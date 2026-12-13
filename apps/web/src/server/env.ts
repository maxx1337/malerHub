import "server-only";
import { parseServerEnv } from "@malerhub/shared/env";

let cached: ReturnType<typeof parseServerEnv> | undefined;

export function serverEnv() {
  cached ??= parseServerEnv(process.env);
  return cached;
}
