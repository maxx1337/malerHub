/**
 * Startvorbereitung des einfachen Servers (server/, ADR 0039 und 0041). Läuft vor jedem Start der App, beliebig oft
 * wiederholbar: Rollen und Migrationen. Den Anmeldelink für den Provider nur auf Wunsch, damit er nie im Protokoll
 * eines dauerhaften Containers steht.
 *
 *   node setup.mjs         # vor jedem Start (compose: setup)
 *   node setup.mjs invite  # dazu Link ausgeben, solange noch kein Provider ein Gerät hat (malerhub new)
 *   node setup.mjs link    # Gerät verloren: neuer Link, alter Passkey und Sitzungen ungültig
 *
 * Braucht einen Postgres-Superuser in MIGRATION_DATABASE_URL, dazu APP_LOGIN_PASSWORD und OPERATOR_URL.
 */
import { connectPostgres, migratePostgresUrl, requireOwnerUrl } from "@malerhub/db/admin";
import { sql } from "drizzle-orm";
import { describeSetupError, isValidLoginPassword, operatorInvite, prepareRoles } from "../src/server-setup";
import { inviteUrl } from "../src/tokens";

const ownerUrl = requireOwnerUrl();
const loginPassword = process.env.APP_LOGIN_PASSWORD ?? "";
const operatorUrl = process.env.OPERATOR_URL ?? "";
if (!isValidLoginPassword(loginPassword) || !operatorUrl) {
  console.error("APP_LOGIN_PASSWORD (mindestens 24 Buchstaben/Ziffern) und OPERATOR_URL angeben.");
  process.exit(1);
}

const { db, close } = connectPostgres(ownerUrl, { max: 1 });
let step = "Verbindung";
try {
  // Sperre für diese Verbindung: Zwei gleichzeitige Starts stören sich nicht.
  await db.execute(sql`SELECT pg_advisory_lock(720191)`);
  // Scheitert ein Befehl, darf sein Text (mit dem Passwort) nicht im Datenbank-Log stehen.
  await db.execute(sql`SET log_min_error_statement = panic`);
  step = "Rollen";
  await prepareRoles(db, loginPassword);
  step = "Migrationen";
  await migratePostgresUrl(ownerUrl);
  console.log("Datenbank ist aktuell.");
  step = "Provider-Einladung";
  const mode = process.argv[2];
  const token =
    mode === "invite" || mode === "link"
      ? await operatorInvite(db, { replaceDevice: mode === "link" })
      : null;
  if (token) {
    console.log("\nHier als Provider anmelden und den Passkey anlegen (24 Stunden gültig, einmalig):");
    console.log(inviteUrl(operatorUrl, token, "/provider/einladung"));
  }
} catch (error) {
  console.error(`Startvorbereitung gescheitert (${step}): ${describeSetupError(error)}`);
  process.exitCode = 1;
} finally {
  await close();
}
