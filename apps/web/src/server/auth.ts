import "server-only";
import { type Auth, createAuth } from "@malerhub/auth";
import { authDb } from "./db";
import { serverEnv } from "./env";

const globalForAuth = globalThis as unknown as { __malerhubAuth?: Auth };

/** Better-Auth-Instanz (Passkey, Einladungen). Siehe ADR 0013. */
export function auth(): Auth {
  if (!globalForAuth.__malerhubAuth) {
    const env = serverEnv();
    globalForAuth.__malerhubAuth = createAuth({
      authDb: authDb(),
      baseUrl: env.APP_URL,
      secret: env.BETTER_AUTH_SECRET,
      production: env.NODE_ENV === "production",
    });
  }
  return globalForAuth.__malerhubAuth;
}
