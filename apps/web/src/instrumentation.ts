/** Einmal beim Start des Servers: Hintergrund-Jobs (pg-boss) starten, nicht blockierend. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startJobsIfEnabled } = await import("./server/jobs");
  void startJobsIfEnabled();
}
