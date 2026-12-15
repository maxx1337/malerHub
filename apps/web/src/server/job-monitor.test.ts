import { afterEach, describe, expect, it, vi } from "vitest";
import { createJobMonitor, monitoredJob, unknownPingJobs } from "./job-monitor";

const PING_URL = "https://kuma.example.test/api/push/geheim123?status=up";
const ALERT_URL = "https://ntfy.example.test/malerhub-geheim";
const NOW = new Date("2026-12-15T03:15:00.000Z");

function mockFetch(impl?: () => Promise<Response>) {
  return vi.fn<typeof fetch>(impl ?? (async () => new Response("ok")));
}

function logs(spy: { mock: { calls: unknown[][] } }): string {
  return spy.mock.calls.map((c) => c.join(" ")).join("\n");
}

afterEach(() => vi.restoreAllMocks());

describe("Job-Überwachung", () => {
  it("pingt nach erfolgreichem Lauf die URL des Jobs", async () => {
    const fetch = mockFetch();
    const monitor = createJobMonitor({ pingUrls: { "cleanup-daily": PING_URL }, alertUrl: ALERT_URL, fetch });
    const run = vi.fn(async () => {});

    await monitoredJob(monitor, "cleanup-daily", 3, run)([{ retryCount: 0 }]);

    expect(run).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toBe(PING_URL);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("pingt nicht ohne Konfiguration und nicht für Jobs ohne eigene URL", async () => {
    const fetch = mockFetch();
    await monitoredJob(createJobMonitor({ fetch }), "cleanup-daily", 3, async () => {})([{ retryCount: 0 }]);
    const monitor = createJobMonitor({ pingUrls: { "reports-tick": PING_URL }, fetch });
    await monitoredJob(monitor, "cleanup-daily", 3, async () => {})([{ retryCount: 0 }]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("meldet den letzten gescheiterten Versuch an ALERT_WEBHOOK_URL, ohne Fehlertext", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = mockFetch();
    const monitor = createJobMonitor({
      pingUrls: { "cleanup-daily": PING_URL },
      alertUrl: ALERT_URL,
      fetch,
      now: () => NOW,
    });
    const error = new Error("Max Mustermann: Datensatz kaputt");
    const handler = monitoredJob(monitor, "cleanup-daily", 3, async () => {
      throw error;
    });

    await expect(handler([{ retryCount: 3 }])).rejects.toBe(error);

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(ALERT_URL);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "Content-Type": "text/plain; charset=utf-8" });
    expect(init?.body).toBe(
      "MalerHub: Job cleanup-daily fehlgeschlagen (2026-12-15T03:15:00.000Z). Details: docker compose logs web",
    );
    expect(String(init?.body)).not.toContain("Mustermann");
    // Log nur mit Fehlerart und Versuch, ohne Fehlertext.
    expect(logs(errorLog)).toBe("Jobs: cleanup-daily fehlgeschlagen (Versuch 4 von 4, Error)");
  });

  it("alarmiert nicht, solange pg-boss noch wiederholt, und nicht ohne ALERT_WEBHOOK_URL", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = mockFetch();
    const failing = async () => {
      throw new Error("kaputt");
    };
    const withAlert = createJobMonitor({ alertUrl: ALERT_URL, fetch });
    await expect(monitoredJob(withAlert, "cleanup-daily", 3, failing)([{ retryCount: 2 }])).rejects.toThrow();
    const withoutAlert = createJobMonitor({ fetch });
    await expect(
      monitoredJob(withoutAlert, "cleanup-daily", 3, failing)([{ retryCount: 3 }]),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("Ping-Fehler (Netz, Timeout, HTTP-Fehler) brechen den Job nicht ab und loggen keine URL", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pingUrls = { "cleanup-daily": PING_URL };
    const failures = [
      mockFetch(async () => {
        throw new TypeError("fetch failed: kuma.example.test/api/push/geheim123");
      }),
      mockFetch(async () => {
        throw new DOMException("Zeit abgelaufen", "TimeoutError");
      }),
      mockFetch(async () => new Response("nein", { status: 500 })),
    ];
    for (const fetch of failures) {
      const handler = monitoredJob(createJobMonitor({ pingUrls, fetch }), "cleanup-daily", 3, async () => {});
      await expect(handler([{ retryCount: 0 }])).resolves.toBeUndefined();
      expect(fetch).toHaveBeenCalledOnce();
    }
    expect(warn).toHaveBeenCalledTimes(3);
    expect(logs(warn)).not.toContain("geheim123");
    expect(logs(warn)).toContain("TimeoutError");
  });

  it("bricht den Ping nach dem Timeout ab", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Antwortet nie, nur das Abbruchsignal beendet den Aufruf.
    const hanging = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const monitor = createJobMonitor({
      pingUrls: { "cleanup-daily": PING_URL },
      fetch: hanging,
      timeoutMs: 20,
    });
    await expect(
      monitoredJob(monitor, "cleanup-daily", 3, async () => {})([{ retryCount: 0 }]),
    ).resolves.toBe(undefined);
  });

  it("Alarm-Fehler verdecken den ursprünglichen Fehler nicht", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = mockFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const error = new Error("kaputt");
    const handler = monitoredJob(
      createJobMonitor({ alertUrl: ALERT_URL, fetch }),
      "cleanup-daily",
      3,
      async () => {
        throw error;
      },
    );
    await expect(handler([{ retryCount: 3 }])).rejects.toBe(error);
  });

  it("findet konfigurierte Ping-Namen ohne passenden Job", () => {
    expect(
      unknownPingJobs({ "cleanup-daily": PING_URL, "cleanup-dayli": PING_URL }, ["cleanup-daily"]),
    ).toEqual(["cleanup-dayli"]);
  });
});
