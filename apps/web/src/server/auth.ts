import "server-only";
import { type Auth, createAuth } from "@malerhub/auth";
import { authDb } from "./db";
import { serverEnv } from "./env";

const globalForAuth = globalThis as unknown as { __malerhubAuth?: Auth };

/** Better-Auth-Instanz (Passkey, Einladungen). Siehe ADR 0014. */
export function auth(): Auth {
  if (!globalForAuth.__malerhubAuth) {
    const env = serverEnv();
    globalForAuth.__malerhubAuth = createAuth({
      authDb: authDb(),
      baseUrl: env.APP_URL,
      secret: env.BETTER_AUTH_SECRET,
      production: env.NODE_ENV === "production",
      entra: { encryptionKey: env.DATA_ENCRYPTION_KEY },
    });
  }
  return globalForAuth.__malerhubAuth;
}
