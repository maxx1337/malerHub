import { can } from "@malerhub/auth";
import type { AppDatabase, TenantContext } from "@malerhub/db";
import { counted, type TodayTask } from "../today";
import { formatDay } from "./domain";
import { needsAttention } from "./overview-view";
import { myCheck, overview } from "./service";

const HREF = "/fuehrerschein";
const ATTENTION_HREF = "/fuehrerschein?zeigen=handeln";

/**
 * Führerscheinkontrolle für „Heute“. Eigene Kontrolle (jede Person, die als Fahrer eingetragen ist):
 * Fotos aufnehmen, neu aufnehmen oder Hinweis auf baldigen Ablauf. Büro/Admin: eingereichte Fotos
 * prüfen (nie die eigenen) und sonstigen Handlungsbedarf. Geschäftsführung: Handlungsbedarf als Info.
 * Nur Anzahlen, keine Namen.
 *
 * Zählweise: Was diese Person prüfen kann, zählt nur unter „prüfen“ und nicht noch einmal beim
 * Handlungsbedarf. Die Fahrerübersicht zählt beides zusammen, ihre Zahl kann deshalb höher sein.
 * Die beiden Zahlen hier stehen getrennt und werden nie addiert (docs/design.md, „Heute“).
 */
export async function licenseToday(
  db: AppDatabase,
  ctx: TenantContext,
  now = new Date(),
): Promise<TodayTask[]> {
  const tasks: TodayTask[] = [];
  const mine = await myCheck(db, ctx, now);
  const state = mine?.check?.state;
  if (state === "open") {
    tasks.push({
      id: "license-mine",
      area: "license",
      title: "Führerschein fotografieren",
      detail: "Vorder- und Rückseite, dauert eine Minute.",
      href: HREF,
      kind: "action",
    });
  } else if (state === "rejected") {
    tasks.push({
      id: "license-mine",
      area: "license",
      title: "Führerschein neu fotografieren",
      detail: "Das Büro braucht neue Fotos.",
      href: HREF,
      kind: "action",
    });
  } else if (state === "overdue") {
    tasks.push({
      id: "license-mine",
      area: "license",
      title: "Führerschein fotografieren (überfällig)",
      detail: "Bitte heute erledigen.",
      href: HREF,
      kind: "action",
    });
  } else if (!mine?.check && mine?.expiresSoon) {
    const until = mine.latestApproved?.licenseExpiresOn;
    tasks.push({
      id: "license-mine",
      area: "license",
      title: "Führerschein läuft bald ab",
      detail: until ? `Gültig bis ${formatDay(until)}. Bitte im Büro Bescheid geben.` : undefined,
      href: HREF,
      kind: "action",
    });
  }

  if (can(ctx, "license.view")) {
    const { rows } = await overview(db, ctx, now);
    const reviewer = can(ctx, "license.review");
    const reviewable = (r: (typeof rows)[number]) =>
      reviewer && r.state === "submitted" && r.userId !== ctx.userId;
    const toReview = rows.filter(reviewable).length;
    if (toReview > 0) {
      tasks.push({
        id: "license-review",
        area: "license",
        title: `${counted(toReview, "Führerschein", "Führerscheine")} prüfen`,
        detail: "Fotos sind eingereicht.",
        href: ATTENTION_HREF,
        kind: "action",
      });
    }
    const other = rows.filter((r) => r.active && needsAttention(r) && !reviewable(r)).length;
    if (other > 0) {
      tasks.push({
        id: "license-attention",
        area: "license",
        title: `Führerscheinkontrolle: ${counted(other, "Fahrer", "Fahrer")} mit Handlungsbedarf`,
        short: `${counted(other, "Fahrer", "Fahrer")} mit Handlungsbedarf`,
        detail: "Offen, überfällig, läuft bald ab oder Klasse fehlt.",
        href: ATTENTION_HREF,
        kind: reviewer ? "action" : "info",
      });
    }
  }
  return tasks;
}
