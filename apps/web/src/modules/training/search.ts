import { can } from "@malerhub/auth";
import type { AppDatabase, TenantContext } from "@malerhub/db";
import type { SearchGroup } from "../search";
import { listTopics } from "./content";
import { myTrainings } from "./service";

/** Unterweisungen in der Suche: eigene Themen, für das Büro alle. */
export async function searchTrainings(
  db: AppDatabase,
  ctx: TenantContext,
  query: string,
  limit: number,
): Promise<SearchGroup> {
  const q = query.toLocaleLowerCase("de-DE");
  const matches = (title: string) => title.toLocaleLowerCase("de-DE").includes(q);
  const mine = (await myTrainings(db, ctx)).rows
    .filter((r) => matches(r.title))
    .map((r) => ({
      id: `mine-${r.topicId}`,
      title: r.title,
      detail: "Meine Unterweisung",
      href: `/unterweisungen/${r.topicId}`,
    }));
  const topics = can(ctx, "training.manage")
    ? (await listTopics(db, ctx))
        .filter((t) => matches(t.title))
        .map((t) => ({
          id: t.id,
          title: t.title,
          detail: t.archived ? "Thema, archiviert" : "Thema bearbeiten",
          href: `/unterweisungen/themen/${t.id}`,
        }))
    : [];
  return { id: "trainings", title: "Unterweisungen", hits: [...mine, ...topics].slice(0, limit) };
}
