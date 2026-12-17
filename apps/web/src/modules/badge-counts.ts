import { can } from "@malerhub/auth";
import type { RoleKey, TenantTx } from "@malerhub/db";
import { unseenAnnouncementCounts } from "./announcements/badge";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "./announcements/domain";
import { unseenReportCounts } from "./reports/badge";
import { MODULE_ID as REPORTS_MODULE } from "./reports/domain";

/**
 * Zähler am App-Symbol je Person: neue offene Meldungen (nur wer Meldungen bearbeitet) plus neue
 * Aushänge (alle). Eine Quelle für App (`/api/badge`) und Push aus den Jobs, damit beide gleich zählen.
 */
export async function badgeCounts(
  tx: TenantTx,
  people: readonly { id: string; role: RoleKey }[],
  modules: readonly string[],
): Promise<Map<string, number>> {
  const total = new Map<string, number>(people.map((p) => [p.id, 0]));
  const add = (counts: Map<string, number>) => {
    for (const [id, n] of counts) total.set(id, (total.get(id) ?? 0) + n);
  };
  if (modules.includes(REPORTS_MODULE)) {
    const managers = people.filter((p) => can(p, "reports.manage")).map((p) => p.id);
    add(await unseenReportCounts(tx, managers));
  }
  if (modules.includes(ANNOUNCEMENTS_MODULE)) {
    add(
      await unseenAnnouncementCounts(
        tx,
        people.map((p) => p.id),
      ),
    );
  }
  return total;
}
