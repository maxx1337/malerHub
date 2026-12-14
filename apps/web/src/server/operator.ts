import "server-only";
import { createOperatorAuth, type OperatorAuth } from "@malerhub/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { authDb, type OperatorDatabase, operatorDb } from "./db";
import { serverEnv } from "./env";

/*
 * Betreiber-Oberfläche (ADR 0021). Nur unter OPERATOR_URL erreichbar (siehe proxy.ts),
 * eigene Anmeldung, Datenzugriff nur über operatorDb() (Rolle operator_service).
 */

const globalForOperator = globalThis as unknown as { __malerhubOperatorAuth?: OperatorAuth };

/** Better-Auth-Instanz der Betreiber; `null`, wenn die Oberfläche abgeschaltet ist. */
export function operatorAuth(): OperatorAuth | null {
  const env = serverEnv();
  if (!env.OPERATOR_URL) return null;
  globalForOperator.__malerhubOperatorAuth ??= createOperatorAuth({
    authDb: authDb(),
    baseUrl: env.OPERATOR_URL,
    secret: env.BETTER_AUTH_SECRET,
    production: env.NODE_ENV === "production",
  });
  return globalForOperator.__malerhubOperatorAuth;
}

export interface CurrentOperator {
  id: string;
  displayName: string;
  db: OperatorDatabase;
}

/** Angemeldeter, aktiver Betreiber auf dem Betreiber-Host; sonst `null`. 404, wenn abgeschaltet/falscher Host. */
export const getOperator = cache(async (): Promise<CurrentOperator | null> => {
  const requestHeaders = await headers();
  const auth = operatorAuth();
  const operatorUrl = serverEnv().OPERATOR_URL;
  // Zweite Sperre neben proxy.ts: nie auf dem App-Host.
  if (!auth || !operatorUrl || requestHeaders.get("host")?.toLowerCase() !== new URL(operatorUrl).host)
    notFound();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const db = operatorDb();
  try {
    const { displayName } = await db.self(session.user.id);
    return { id: session.user.id, displayName, db };
  } catch {
    return null; // gesperrt
  }
});

/** Für Seiten und Server Actions der Betreiber-Oberfläche: ohne Anmeldung zur Anmeldeseite. */
export async function requireOperator(): Promise<CurrentOperator> {
  const operator = await getOperator();
  if (!operator) redirect("/betreiber/anmelden");
  return operator;
}
