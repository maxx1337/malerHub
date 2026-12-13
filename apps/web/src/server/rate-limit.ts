/**
 * Einfaches Rate Limit im Speicher (feste Zeitfenster). Reicht für eine App-Instanz
 * (Docker Compose, ADR 0008). Bei mehreren Instanzen auf Postgres umstellen.
 */
export interface RateLimiter {
  /** `null` = erlaubt, sonst Sekunden bis zum nächsten Fenster. */
  hit(key: string): number | null;
}

export function createRateLimiter(opts: { max: number; windowMs: number; now?: () => number }): RateLimiter {
  const now = opts.now ?? Date.now;
  const windows = new Map<string, { start: number; count: number }>();

  return {
    hit(key) {
      const t = now();
      // Abgelaufene Fenster gelegentlich aufräumen, damit die Map nicht wächst.
      if (windows.size > 10_000) {
        for (const [k, w] of windows) if (t - w.start >= opts.windowMs) windows.delete(k);
      }
      const w = windows.get(key);
      if (!w || t - w.start >= opts.windowMs) {
        windows.set(key, { start: t, count: 1 });
        return null;
      }
      w.count++;
      return w.count > opts.max ? Math.ceil((w.start + opts.windowMs - t) / 1000) : null;
    },
  };
}
