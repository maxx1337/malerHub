/**
 * Startpunkt des Sync-Dienstes im Büro.
 *
 *   pnpm --filter @malerhub/sync-winworker start            # Dauerbetrieb (alle SYNC_INTERVAL_MINUTES)
 *   pnpm --filter @malerhub/sync-winworker start --once     # ein Lauf (z. B. Windows-Aufgabenplanung)
 *   pnpm --filter @malerhub/sync-winworker start --dry-run  # lesen und prüfen, nichts senden
 */
import { parseSyncWinworkerEnv } from "@malerhub/shared/env";
import { createImportClient } from "./push";
import { createMockSource } from "./source/mock";
import { connectWinWorker } from "./source/mssql";
import type { WinWorkerSource } from "./source/types";
import { runSync, type SyncLogger } from "./sync";

const args = new Set(process.argv.slice(2));
const once = args.has("--once") || args.has("--dry-run");
const dryRun = args.has("--dry-run");

const logger: SyncLogger = {
  info: (m) => console.log(`${new Date().toISOString()} INFO ${m}`),
  warn: (m) => console.warn(`${new Date().toISOString()} WARN ${m}`),
};
/** Nur die Meldung, nie Stacktraces mit Verbindungsdaten. */
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Unbekannter Fehler");

const env = parseSyncWinworkerEnv(process.env);
if (!dryRun && (!env.MALERHUB_IMPORT_URL || !env.MALERHUB_IMPORT_API_KEY)) {
  console.error("MALERHUB_IMPORT_URL und MALERHUB_IMPORT_API_KEY fehlen (oder --dry-run verwenden).");
  process.exit(1);
}
const client =
  dryRun || !env.MALERHUB_IMPORT_URL || !env.MALERHUB_IMPORT_API_KEY
    ? null
    : createImportClient({ baseUrl: env.MALERHUB_IMPORT_URL, apiKey: env.MALERHUB_IMPORT_API_KEY });

async function runOnce(): Promise<boolean> {
  let source: WinWorkerSource | undefined;
  try {
    source = env.WINWORKER_SOURCE === "mssql" ? await connectWinWorker(env) : createMockSource();
    logger.info(`Sync startet (Quelle: ${env.WINWORKER_SOURCE}${dryRun ? ", Probelauf" : ""}).`);
    const results = await runSync({ source, client, logger });
    const skipped = results.filter((r) => r.outcome === "skipped").length;
    logger.info(`Sync fertig${skipped ? `, ${skipped} Entität(en) übersprungen` : ""}.`);
    return skipped === 0;
  } catch (e) {
    logger.warn(`Sync fehlgeschlagen: ${errorMessage(e)}`);
    return false;
  } finally {
    await source?.close().catch(() => {});
  }
}

if (once) {
  process.exit((await runOnce()) ? 0 : 1);
}

let stopping = false;
let timer: NodeJS.Timeout | undefined;
const stop = () => {
  stopping = true;
  clearTimeout(timer);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const loop = async () => {
  await runOnce();
  if (!stopping) timer = setTimeout(loop, env.SYNC_INTERVAL_MINUTES * 60_000);
};
await loop();
