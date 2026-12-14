/**
 * Betreiber-Werkzeug: Betreiber-Konten für die Betreiber-Oberfläche verwalten (ADR 0021).
 * Läuft mit der Owner-Verbindung (MIGRATION_DATABASE_URL). Bewusst nicht über die Oberfläche.
 *
 *   pnpm auth:operator --new "Vorname Nachname"   # legt an und gibt den Einladungslink aus
 *   pnpm auth:operator --invite <id>               # neuer Link (z. B. neues Gerät, alter ungültig)
 *   pnpm auth:operator --disable <id>              # sperren, Sitzungen beenden
 *   pnpm auth:operator --enable <id>
 *   pnpm auth:operator --list
 *
 * Der Link zeigt auf OPERATOR_URL; nur der Hash des Tokens wird gespeichert.
 */
import { parseArgs } from "node:util";
import { operatorSessions, operators } from "@malerhub/db";
import { connectPostgres, requireOwnerUrl } from "@malerhub/db/admin";
import { asc, eq } from "drizzle-orm";
import * as z from "zod";
import { hashInviteToken, INVITE_TTL_MS, inviteUrl, newInviteToken } from "../src/tokens";

const { values } = parseArgs({
  options: {
    new: { type: "string" },
    invite: { type: "string" },
    disable: { type: "string" },
    enable: { type: "string" },
    list: { type: "boolean" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const idArg = (value: string | undefined) => {
  const id = z.uuid().safeParse(value);
  if (!id.success) fail("Betreiber-ID (UUID) angeben, siehe --list.");
  return id.data;
};

const operatorUrl = process.env.OPERATOR_URL;
if ((values.new || values.invite) && !operatorUrl)
  fail("OPERATOR_URL setzen (Adresse der Betreiber-Oberfläche).");
const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });

/** Neuer Einladungslink; ersetzt einen offenen. */
async function invite(operatorId: string): Promise<void> {
  if (!operatorUrl) return;
  const token = newInviteToken();
  const rows = await db
    .update(operators)
    .set({
      inviteTokenHash: hashInviteToken(token),
      inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
      updatedAt: new Date(),
    })
    .where(eq(operators.id, operatorId))
    .returning({ id: operators.id });
  if (rows.length === 0) fail("Betreiber nicht gefunden.");
  console.log(inviteUrl(operatorUrl, token, "/betreiber/einladung"));
}

try {
  if (values.new) {
    const [created] = await db
      .insert(operators)
      .values({ displayName: values.new.trim() })
      .returning({ id: operators.id });
    if (!created) fail("Betreiber konnte nicht angelegt werden.");
    console.log(`Betreiber angelegt: ${created.id}`);
    await invite(created.id);
  } else if (values.invite) {
    await invite(idArg(values.invite));
  } else if (values.disable || values.enable) {
    const id = idArg(values.disable ?? values.enable);
    const status = values.disable ? "disabled" : "active";
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(operators)
        .set({ status, inviteTokenHash: null, inviteExpiresAt: null, updatedAt: new Date() })
        .where(eq(operators.id, id))
        .returning({ id: operators.id });
      if (rows.length === 0) fail("Betreiber nicht gefunden.");
      if (status === "disabled") await tx.delete(operatorSessions).where(eq(operatorSessions.operatorId, id));
    });
    console.log(status === "disabled" ? "Gesperrt, Sitzungen beendet." : "Entsperrt.");
  } else if (values.list) {
    console.table(
      await db
        .select({ id: operators.id, name: operators.displayName, status: operators.status })
        .from(operators)
        .orderBy(asc(operators.createdAt)),
    );
  } else {
    fail("--new <Name>, --invite <id>, --disable <id>, --enable <id> oder --list angeben.");
  }
} finally {
  await close();
}
