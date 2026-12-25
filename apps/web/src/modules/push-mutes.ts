import { can } from "@malerhub/auth";
import {
  type AppDatabase,
  PUSH_TOPICS,
  type PushTopic,
  pushMutes,
  type TenantContext,
  type TenantTx,
} from "@malerhub/db";
import { and, eq, inArray } from "drizzle-orm";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "./announcements/domain";
import { MODULE_ID as REPORTS_MODULE } from "./reports/domain";

/**
 * Abschaltbare Benachrichtigungen je Person (Tabelle `push_mutes`, Zeile = aus). Hinweise zur
 * Führerscheinkontrolle und zu Unterweisungen sind Pflicht und nicht abschaltbar. Der Zähler am App-Symbol zählt weiter.
 */
export interface PushTopicOption {
  topic: PushTopic;
  label: string;
  hint: string;
}

const OPTIONS: Record<PushTopic, Omit<PushTopicOption, "topic">> = {
  "reports-new": { label: "Neue Meldungen von der Baustelle", hint: "Für Büro und Admin." },
  "reports-done": { label: "Meine Meldung wurde erledigt", hint: "Wenn das Büro Ihre Meldung erledigt." },
  announcements: { label: "Neue Aushänge", hint: "Wenn das Büro etwas für alle aushängt." },
};

/** Themen, die für diese Person in Frage kommen (Rolle und eingeschaltete Module). */
export function pushTopicsFor(
  ctx: Pick<TenantContext, "role">,
  modules: readonly string[],
): PushTopicOption[] {
  const relevant: Record<PushTopic, boolean> = {
    "reports-new": modules.includes(REPORTS_MODULE) && can(ctx, "reports.manage"),
    "reports-done": modules.includes(REPORTS_MODULE),
    announcements: modules.includes(ANNOUNCEMENTS_MODULE),
  };
  return PUSH_TOPICS.filter((t) => relevant[t]).map((topic) => ({ topic, ...OPTIONS[topic] }));
}

export const isPushTopic = (v: unknown): v is PushTopic => PUSH_TOPICS.includes(v as PushTopic);

/** Eigene abgeschaltete Themen. */
export async function myPushMutes(db: AppDatabase, ctx: TenantContext): Promise<Set<PushTopic>> {
  const rows = await db.withTenant(ctx, (tx) => tx.select({ topic: pushMutes.topic }).from(pushMutes));
  return new Set(rows.map((r) => r.topic));
}

/** Thema für sich selbst an- oder abschalten (gilt für alle eigenen Geräte). */
export async function setPushMute(
  db: AppDatabase,
  ctx: TenantContext,
  topic: PushTopic,
  muted: boolean,
): Promise<void> {
  await db.withTenant(ctx, async (tx) => {
    if (muted) {
      await tx
        .insert(pushMutes)
        .values({ tenantId: ctx.tenantId, userId: ctx.userId, topic })
        .onConflictDoNothing();
    } else {
      await tx.delete(pushMutes).where(and(eq(pushMutes.userId, ctx.userId), eq(pushMutes.topic, topic)));
    }
  });
}

/** Für Jobs: Personen ohne Push zu diesem Thema herausfiltern. */
export async function withoutMuted<T extends { id: string }>(
  tx: TenantTx,
  people: readonly T[],
  topic: PushTopic,
): Promise<T[]> {
  if (people.length === 0) return [];
  const muted = await tx
    .select({ userId: pushMutes.userId })
    .from(pushMutes)
    .where(
      and(
        eq(pushMutes.topic, topic),
        inArray(
          pushMutes.userId,
          people.map((p) => p.id),
        ),
      ),
    );
  const off = new Set(muted.map((m) => m.userId));
  return people.filter((p) => !off.has(p.id));
}
