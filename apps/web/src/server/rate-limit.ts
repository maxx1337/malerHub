/**
 * Einfaches Rate Limit im Speicher (feste Zeitfenster). Reicht für eine App-Instanz
 * (Docker Compose, ADR 0008). Bei mehreren Instanzen auf Postgres umstellen.
 */
export interface RateLimiter {
  /** `null` = erlaubt, sonst Sekunden bis zum nächsten Fenster. */
  hit(key: string): number | null;
}

const MAX_KEYS = 10_000;

export function createRateLimiter(opts: { max: number; windowMs: number; now?: () => number }): RateLimiter {
  const now = opts.now ?? Date.now;
  const windows = new Map<string, { start: number; count: number }>();

  return {
    hit(key) {
      const t = now();
      // Abgelaufene Fenster gelegentlich aufräumen, damit die Map nicht wächst.
      if (windows.size > MAX_KEYS) {
        for (const [k, w] of windows) if (t - w.start >= opts.windowMs) windows.delete(k);
        // Immer noch voll (z. B. viele gefälschte Adressen): neu beginnen statt unbegrenzt zu wachsen.
        if (windows.size > MAX_KEYS) windows.clear();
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

/**
 * Client-Adresse hinter Caddy: letzter Eintrag in X-Forwarded-For (vom eigenen Proxy angehängt,
 * nicht vom Client fälschbar). Ohne Proxy (lokal) teilen sich alle einen Eimer.
 */
export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unbekannt";
}
