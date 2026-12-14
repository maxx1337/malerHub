/**
 * Betreiber-Werkzeug: Einladungslink für eine Person erzeugen, z. B. den ersten
 * Admin eines neuen Betriebs. Läuft mit der Owner-Verbindung (MIGRATION_DATABASE_URL).
 *
 *   pnpm auth:invite --tenant muster-maler --email aadmin@example.test
 *   pnpm auth:invite --user <uuid>
 *   pnpm auth:invite --tenant muster-maler --new-admin "Vorname Nachname"
 *
 * Gibt nur den Link aus (Token steht nur dort, gespeichert wird der Hash).
 */
import { parseArgs } from "node:util";
import { auditLog, invitations, type TenantTx, tenantAppUrl, tenants, users } from "@malerhub/db";
import { connectPostgres, requireOwnerUrl } from "@malerhub/db/admin";
import { and, eq, isNull, sql } from "drizzle-orm";
import { hashInviteToken, INVITE_TTL_MS, inviteUrl, newInviteToken } from "../src/tokens";

const { values } = parseArgs({
  options: {
    tenant: { type: "string" },
    email: { type: "string" },
    user: { type: "string" },
    "new-admin": { type: "string" },
  },
});

const baseUrl = process.env.APP_URL ?? "http://localhost:3000";
const { db, close } = connectPostgres(requireOwnerUrl(), { max: 1 });

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

try {
  let userId = values.user;
  let tenantId: string | undefined;

  if (!userId) {
    if (!values.tenant) fail("--tenant <slug> oder --user <id> angeben.");
    const [tenant] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, values.tenant));
    if (!tenant) fail("Betrieb nicht gefunden.");
    tenantId = tenant.id;
    if (values["new-admin"]) {
      const [created] = await db
        .insert(users)
        .values({ tenantId, roleKey: "admin", displayName: values["new-admin"], email: values.email ?? null })
        .returning({ id: users.id });
      userId = created?.id;
    } else if (values.email) {
      const [found] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.tenantId, tenantId), sql`lower(${users.email}) = lower(${values.email})`));
      userId = found?.id;
    }
  }
  if (!userId) fail("Person nicht gefunden.");

  const [user] = await db
    .select({ id: users.id, tenantId: users.tenantId })
    .from(users)
    .where(eq(users.id, userId));
  if (!user || (tenantId && user.tenantId !== tenantId)) fail("Person nicht gefunden.");

  const token = newInviteToken();
  const linkBase = await db.transaction(async (tx) => {
    await tx.delete(invitations).where(and(eq(invitations.userId, user.id), isNull(invitations.usedAt)));
    const [inv] = await tx
      .insert(invitations)
      .values({
        tenantId: user.tenantId,
        userId: user.id,
        tokenHash: hashInviteToken(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      })
      .returning({ id: invitations.id });
    await tx.insert(auditLog).values({
      tenantId: user.tenantId,
      actorUserId: null,
      action: "create",
      entityType: "invitation",
      entityId: inv?.id ?? null,
      details: { userId: user.id, by: "operator" },
    });
    // Passkeys gelten pro Domain: bestätigte eigene Adresse des Betriebs, sonst APP_URL.
    return tenantAppUrl(tx as unknown as TenantTx, user.tenantId, baseUrl);
  });
  console.log(inviteUrl(linkBase, token));
} finally {
  await close();
}
