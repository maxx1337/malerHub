import { isIPv6 } from "node:net";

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
 * IPv6 nur als /64: So viele Adressen hat jeder Anschluss, einzeln gezählt wäre das Limit umgehbar.
 */
export function clientIp(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (!ip) return "unbekannt";
  return isIPv6(ip) ? ipv6Key(ip) : ip;
}

function ipv6Key(ip: string): string {
  // URL normalisiert die Schreibweise (Kleinbuchstaben, ohne führende Nullen, IPv4-Teil als Hex).
  const normalized = new URL(`http://[${ip.replace(/%.*$/, "")}]`).hostname.slice(1, -1);
  const [head = "", tail] = normalized.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end];

  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups
      .slice(6)
      .map((group) => Number.parseInt(group, 16))
      .flatMap((n) => [n >> 8, n & 255])
      .join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
