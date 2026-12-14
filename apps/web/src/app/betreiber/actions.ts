"use server";
import {
  encryptSecret,
  hashInviteToken,
  INVITE_TTL_MS,
  inviteUrl,
  newInviteToken,
  parseEncryptionKey,
} from "@malerhub/auth";
import { generateImportKey } from "@malerhub/shared/import-key";
import { isValidTenantSlug } from "@malerhub/shared/tenant-slug";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { MODULES } from "@/modules/registry";
import { serverEnv } from "@/server/env";
import { type CurrentOperator, requireOperator } from "@/server/operator";

/*
 * Server Actions der Betreiber-Oberfläche (ADR 0021). Jede beginnt mit requireOperator();
 * Datenzugriff nur über operator.db (Rolle operator_service, Audit im Betrieb).
 */

export type OperatorResult = { ok: true; message: string; secret?: string } | { ok: false; message: string };

const fail = (message: string): OperatorResult => ({ ok: false, message });
const INVALID = fail("Bitte die Eingaben prüfen.");
const name = z.string().trim().min(2).max(100);

/** Betreiber + Betrieb zum Kürzel; `null`, wenn es ihn nicht gibt. */
async function tenantOf(
  slug: string,
): Promise<{ operator: CurrentOperator; tenantId: string; modules: string[] } | null> {
  const operator = await requireOperator();
  const tenant = await operator.db.tenantBySlug(operator.id, slug);
  return tenant ? { operator, tenantId: tenant.id, modules: tenant.modules } : null;
}

const done = (slug: string, message: string, secret?: string): OperatorResult => {
  revalidatePath(`/betreiber/${slug}`);
  return { ok: true, message, secret };
};

export async function createTenantAction(
  _prev: OperatorResult | null,
  form: FormData,
): Promise<OperatorResult> {
  const operator = await requireOperator();
  const input = z
    .object({ slug: z.string().trim().toLowerCase().refine(isValidTenantSlug), name })
    .safeParse({ slug: form.get("slug"), name: form.get("name") });
  if (!input.success) {
    return fail(
      "Kürzel: 2–40 Zeichen, nur a–z, 0–9 und Bindestrich (nicht „anmelden“/„einladung“). Name: 2–100 Zeichen.",
    );
  }
  const created = await operator.db.createTenant(operator.id, input.data);
  if (!created) return fail("Dieses Kürzel ist schon vergeben.");
  redirect(`/betreiber/${input.data.slug}`);
}

export async function updateTenantAction(
  slug: string,
  _prev: OperatorResult | null,
  form: FormData,
): Promise<OperatorResult> {
  const ctx = await tenantOf(slug);
  if (!ctx) return fail("Betrieb nicht gefunden.");
  const known = new Set(MODULES.map((m) => m.id));
  const input = z
    .object({
      name,
      status: z.enum(["active", "suspended"]),
      modules: z.array(z.string().refine((m) => known.has(m))),
    })
    .safeParse({ name: form.get("name"), status: form.get("status"), modules: form.getAll("modules") });
  if (!input.success) return INVALID;
  // Module, die das Formular nicht kennt (nicht in der Registry), bleiben unverändert.
  const modules = [...input.data.modules, ...ctx.modules.filter((m) => !known.has(m))];
  await ctx.operator.db.updateTenant(ctx.operator.id, ctx.tenantId, { ...input.data, modules });
  return done(slug, "Gespeichert.");
}

export async function createImportKeyAction(
  slug: string,
  _prev: OperatorResult | null,
  form: FormData,
): Promise<OperatorResult> {
  const ctx = await tenantOf(slug);
  if (!ctx) return fail("Betrieb nicht gefunden.");
  const input = name.safeParse(form.get("name"));
  if (!input.success) return INVALID;
  const { key, keyHash, keyPrefix } = generateImportKey();
  await ctx.operator.db.createImportKey(ctx.operator.id, ctx.tenantId, {
    name: input.data,
    keyHash,
    keyPrefix,
  });
  return done(
    slug,
    "Schlüssel erstellt. Er wird nur jetzt angezeigt – direkt beim Sync-Dienst eintragen.",
    key,
  );
}

export async function revokeImportKeyAction(slug: string, form: FormData): Promise<void> {
  const ctx = await tenantOf(slug);
  const keyId = z.uuid().safeParse(form.get("keyId"));
  if (!ctx || !keyId.success) return;
  await ctx.operator.db.revokeImportKey(ctx.operator.id, ctx.tenantId, keyId.data);
  revalidatePath(`/betreiber/${slug}`);
}

export async function saveEntraAction(
  slug: string,
  _prev: OperatorResult | null,
  form: FormData,
): Promise<OperatorResult> {
  const ctx = await tenantOf(slug);
  if (!ctx) return fail("Betrieb nicht gefunden.");
  const env = serverEnv();
  if (!env.DATA_ENCRYPTION_KEY)
    return fail("DATA_ENCRYPTION_KEY fehlt auf dem Server – Microsoft-Anmeldung ist aus.");
  const input = z
    .object({
      directoryId: z.uuid(),
      clientId: z.string().trim().min(1).max(200),
      clientSecret: z.string().trim().min(1).max(500),
    })
    .safeParse({
      directoryId: form.get("directoryId"),
      clientId: form.get("clientId"),
      clientSecret: form.get("clientSecret"),
    });
  if (!input.success) return INVALID;
  const { clientSecret, ...rest } = input.data;
  const clientSecretEnc = encryptSecret(
    clientSecret,
    parseEncryptionKey(env.DATA_ENCRYPTION_KEY),
    ctx.tenantId,
  );
  await ctx.operator.db.saveEntra(ctx.operator.id, ctx.tenantId, { ...rest, clientSecretEnc });
  return done(slug, "Microsoft-Anmeldung eingerichtet.");
}

export async function disableEntraAction(slug: string): Promise<void> {
  const ctx = await tenantOf(slug);
  if (!ctx) return;
  await ctx.operator.db.disableEntra(ctx.operator.id, ctx.tenantId);
  revalidatePath(`/betreiber/${slug}`);
}

/** Neuer Einladungslink für einen Admin (alter offener Link wird ungültig). */
async function inviteLink(
  ctx: { operator: CurrentOperator; tenantId: string },
  userId: string,
): Promise<string | null> {
  const token = newInviteToken();
  const ok = await ctx.operator.db.replaceAdminInvitation(ctx.operator.id, ctx.tenantId, {
    userId,
    tokenHash: hashInviteToken(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
  });
  return ok ? inviteUrl(serverEnv().APP_URL, token) : null;
}

const INVITE_HINT = "Einladungslink (24 Stunden gültig, nur einmal nutzbar) – nur jetzt sichtbar:";

export async function createAdminAction(
  slug: string,
  _prev: OperatorResult | null,
  form: FormData,
): Promise<OperatorResult> {
  const ctx = await tenantOf(slug);
  if (!ctx) return fail("Betrieb nicht gefunden.");
  const input = z
    .object({
      displayName: name,
      email: z.union([z.literal(""), z.email().max(200)]).transform((v) => (v ? v.toLowerCase() : null)),
    })
    .safeParse({ displayName: form.get("displayName"), email: form.get("email") ?? "" });
  if (!input.success) return INVALID;
  const admin = await ctx.operator.db.createAdmin(ctx.operator.id, ctx.tenantId, input.data);
  if (!admin) return fail("Diese E-Mail gibt es im Betrieb schon.");
  const link = await inviteLink(ctx, admin.id);
  return link ? done(slug, `Admin angelegt. ${INVITE_HINT}`, link) : fail("Einladung fehlgeschlagen.");
}

export async function inviteAdminAction(
  slug: string,
  _prev: OperatorResult | null,
  form: FormData,
): Promise<OperatorResult> {
  const ctx = await tenantOf(slug);
  const userId = z.uuid().safeParse(form.get("userId"));
  if (!ctx || !userId.success) return fail("Admin nicht gefunden.");
  const link = await inviteLink(ctx, userId.data);
  return link ? done(slug, INVITE_HINT, link) : fail("Admin nicht gefunden oder gesperrt.");
}
