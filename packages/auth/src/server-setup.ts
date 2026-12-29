import { operatorPasskeys, operatorSessions, operators } from "@malerhub/db";
import { type AnyDatabase, MigrationOrderError } from "@malerhub/db/admin";
import { eq, sql } from "drizzle-orm";
import { hashInviteToken, INVITE_TTL_MS, newInviteToken } from "./tokens";

/** Rollen der App ohne Anmeldung (Bedeutung: docs/operations.md, „Datenbank-Rollen“). */
export const APP_ROLES = [
  "app_user",
  "auth_service",
  "import_service",
  "job_service",
  "job_queue",
  "operator_service",
] as const;

/** Meldung für den Menschen am Server, ohne Datenwerte. */
export class SetupError extends Error {}

/** Nur Buchstaben und Ziffern: Der Wert steht im SQL-Text (ALTER ROLE nimmt keine Parameter). */
export const isValidLoginPassword = (value: string) => /^[A-Za-z0-9]{24,}$/.test(value);

/**
 * Legt die Datenbank-Rollen an bzw. setzt ihre Rechte zurück. Beliebig oft wiederholbar, braucht einen Superuser.
 * `app_login` hat ohne `SET ROLE` keine Rechte und umgeht RLS nie (wie infra/postgres/bin/mh-db-roles).
 */
export async function prepareRoles(db: AnyDatabase, loginPassword: string): Promise<void> {
  if (!isValidLoginPassword(loginPassword))
    throw new SetupError("Passwort für app_login: mindestens 24 Buchstaben/Ziffern.");
  const run = (statement: string) => db.execute(sql.raw(statement));
  const restricted = "NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION";
  for (const role of [...APP_ROLES, "app_login"]) {
    await run(
      `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role}; END IF; END $$`,
    );
  }
  for (const role of APP_ROLES) {
    await run(`ALTER ROLE ${role} NOLOGIN ${restricted}`);
    await run(`GRANT ${role} TO app_login WITH INHERIT FALSE, SET TRUE`);
  }
  await run(`ALTER ROLE app_login LOGIN ${restricted} PASSWORD '${loginPassword}'`);
  await run("ALTER ROLE app_login SET statement_timeout = '30s'");
  await run("ALTER ROLE app_login SET idle_in_transaction_session_timeout = '60s'");
}

/**
 * Einladung für den Provider (Klartext-Token) oder `null`, wenn keine nötig ist.
 * - Ohne `replaceDevice`: nur solange noch kein Provider einen Passkey hat. Legt beim ersten Mal das Konto an.
 * - `replaceDevice`: Gerät verloren. Bisherige Passkeys und Sitzungen sind danach ungültig.
 */
export async function operatorInvite(
  db: AnyDatabase,
  options: { replaceDevice: boolean },
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: operators.id }).from(operators).limit(2);
    if (!options.replaceDevice) {
      const [passkey] = await tx.select({ id: operatorPasskeys.id }).from(operatorPasskeys).limit(1);
      if (passkey || existing.length > 1) return null;
    }
    // Nie raten, wessen Gerät weg ist.
    if (existing.length > 1)
      throw new SetupError(
        "Mehrere Provider-Konten. Verwalten mit: docker compose run --rm tool operator --list",
      );
    const [operator] =
      existing.length === 1
        ? existing
        : await tx.insert(operators).values({ displayName: "Provider" }).returning({ id: operators.id });
    if (!operator) throw new SetupError("Provider konnte nicht angelegt werden.");
    if (options.replaceDevice) {
      await tx.delete(operatorSessions).where(eq(operatorSessions.operatorId, operator.id));
      await tx.delete(operatorPasskeys).where(eq(operatorPasskeys.operatorId, operator.id));
    }
    const token = newInviteToken();
    const now = new Date();
    await tx
      .update(operators)
      .set({
        inviteTokenHash: hashInviteToken(token),
        inviteExpiresAt: new Date(now.getTime() + INVITE_TTL_MS),
        updatedAt: now,
      })
      .where(eq(operators.id, operator.id));
    return token;
  });
}

/** Fehler ohne SQL-Text und Datenwerte: Beides kann Personendaten oder das Passwort enthalten. */
export function describeSetupError(error: unknown): string {
  if (error instanceof SetupError || error instanceof MigrationOrderError) return error.message;
  const cause = error instanceof Error && error.cause ? error.cause : error;
  if (typeof cause !== "object" || cause === null) return "unbekannt";
  const fields = cause as Record<string, unknown>;
  const known = ["code", "table_name", "constraint_name", "routine"].flatMap((key) =>
    typeof fields[key] === "string" ? [`${key}=${fields[key]}`] : [],
  );
  return known.join(" ") || "unbekannt";
}
