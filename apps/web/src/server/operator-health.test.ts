import { describe, expect, it } from "vitest";
import {
  type ConfigFacts,
  collectProblems,
  configChecks,
  describeCron,
  latestPerEntity,
  type QueueInfo,
  type QueueRun,
  queueHealth,
  type SyncRunInfo,
  syncRunHealth,
  type TenantSync,
  toQueueInfos,
} from "./operator-health";

const now = new Date("2026-12-21T09:42:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

const completedRun: QueueRun = {
  state: "completed",
  createdOn: minutesAgo(12),
  startedOn: minutesAgo(12),
  completedOn: minutesAgo(12),
  retryCount: 0,
};
const failedRun: QueueRun = { ...completedRun, state: "failed" };

const queue = (over: Partial<QueueInfo> = {}): QueueInfo => ({
  name: "reports-tick",
  cron: "*/15 * * * *",
  ready: 0,
  deferred: 0,
  active: 0,
  failed: 0,
  lastRun: completedRun,
  ...over,
});

const run = (over: Partial<SyncRunInfo> = {}): SyncRunInfo => ({
  id: "r1",
  entity: "customers",
  status: "complete",
  chunksTotal: 2,
  chunksReceived: 2,
  rowCount: 10,
  createdAt: minutesAgo(10),
  completedAt: minutesAgo(10),
  appliedAt: minutesAgo(5),
  ...over,
});

const tenant = (runs: SyncRunInfo[], over: Partial<TenantSync> = {}): TenantSync => ({
  slug: "muster",
  name: "Muster Malerbetrieb",
  status: "active",
  runs,
  ...over,
});

describe("toQueueInfos", () => {
  it("übernimmt Anzahlen und letzten Lauf, nie Nutz- oder Fehlerdaten", () => {
    const job = {
      id: "j1",
      state: "failed" as const,
      createdOn: minutesAgo(5),
      startedOn: minutesAgo(5),
      completedOn: minutesAgo(4),
      retryCount: 3,
      data: { geheim: "x" },
      output: { message: "Fehler mit Inhalt" },
    };
    const [a, b] = toQueueInfos(
      ["winworker-apply", "cleanup-daily"],
      [{ name: "winworker-apply", readyCount: 1, deferredCount: 2, activeCount: 0, failedCount: 4 }],
      [{ name: "winworker-apply", cron: "*/15 * * * *", lastJobId: "j1" }],
      [job],
    );
    expect(a).toEqual({
      name: "winworker-apply",
      cron: "*/15 * * * *",
      ready: 1,
      deferred: 2,
      active: 0,
      failed: 4,
      lastRun: {
        state: "failed",
        createdOn: job.createdOn,
        startedOn: job.startedOn,
        completedOn: job.completedOn,
        retryCount: 3,
      },
    });
    expect(JSON.stringify(a)).not.toContain("Inhalt");
    expect(b).toEqual({
      name: "cleanup-daily",
      cron: null,
      ready: 0,
      deferred: 0,
      active: 0,
      failed: 0,
      lastRun: null,
    });
  });
});

describe("describeCron", () => {
  it("übersetzt die Zeitpläne der App", () => {
    expect(describeCron("*/15 * * * *")).toBe("alle 15 Min.");
    expect(describeCron("*/5 * * * *")).toBe("alle 5 Min.");
    expect(describeCron("15 3 * * *")).toBe("täglich 03:15 Uhr");
    expect(describeCron(null)).toBe("ohne Zeitplan");
  });

  it("lässt Unbekanntes als cron stehen", () => {
    expect(describeCron("0 8 * * 1-5")).toBe("0 8 * * 1-5");
    expect(describeCron("unsinn")).toBe("unsinn");
  });
});

describe("queueHealth", () => {
  it("letzter Lauf gescheitert ist ein Fehler, auch wenn gerade etwas läuft", () => {
    expect(queueHealth(queue({ lastRun: failedRun, active: 1 })).health).toBe("error");
  });

  it("aufbewahrte Fehler bei erfolgreichem letztem Lauf sind eine Warnung", () => {
    expect(queueHealth(queue({ failed: 2 }))).toEqual({ health: "warning", label: "Fehler zuletzt" });
    expect(queueHealth(queue())).toEqual({ health: "ok", label: "OK" });
    expect(queueHealth(queue({ active: 1 })).health).toBe("running");
  });
});

describe("syncRunHealth", () => {
  it("unterscheidet Empfang, Übernahme und Hängenbleiben", () => {
    expect(syncRunHealth(run({ status: "receiving", chunksReceived: 1, appliedAt: null }), now)).toEqual({
      health: "running",
      label: "Empfängt 1 von 2",
    });
    expect(
      syncRunHealth(run({ status: "receiving", createdAt: minutesAgo(61), appliedAt: null }), now).health,
    ).toBe("error");
    expect(syncRunHealth(run({ appliedAt: null }), now).label).toBe("Wartet auf Übernahme");
    expect(syncRunHealth(run({ appliedAt: null, completedAt: minutesAgo(31) }), now).label).toBe(
      "Nicht übernommen",
    );
    expect(syncRunHealth(run({ status: "held", appliedAt: null }), now).label).toBe("Zurückgehalten");
    expect(syncRunHealth(run(), now)).toEqual({ health: "ok", label: "Übernommen" });
  });
});

describe("collectProblems", () => {
  const ok = { jobs: { state: "ok" as const, queues: [queue()] }, system: [], now };

  it("alles gut: keine Probleme", () => {
    expect(collectProblems({ ...ok, tenants: [tenant([run()])] })).toEqual([]);
  });

  it("nur der neueste Lauf je Datenart zählt", () => {
    const older = run({ id: "alt", status: "receiving", createdAt: minutesAgo(600), appliedAt: null });
    expect(latestPerEntity([run(), older]).map((r) => r.id)).toEqual(["r1"]);
    expect(collectProblems({ ...ok, tenants: [tenant([run(), older])] })).toEqual([]);
  });

  it("meldet Jobfehler, zurückgehaltene und stille Syncs, Fehler zuerst", () => {
    const failed = queue({ name: "winworker-apply", lastRun: failedRun });
    const problems = collectProblems({
      jobs: { state: "ok", queues: [queue(), failed] },
      tenants: [
        tenant([run({ status: "held", appliedAt: null })]),
        tenant([run({ createdAt: minutesAgo(27 * 60) })], { slug: "still", name: "Stiller Betrieb" }),
      ],
      system: [{ key: "storage", label: "Dateispeicher", health: "error", value: "nicht erreichbar" }],
      now,
    });
    expect(problems.map((p) => [p.tone, p.text])).toEqual([
      ["error", "Job winworker-apply: letzter Lauf fehlgeschlagen"],
      ["error", "Dateispeicher: nicht erreichbar"],
      [
        "warning",
        "Sync Muster Malerbetrieb: Kunden zurückgehalten (deutlich weniger Zeilen, Admin des Betriebs prüft)",
      ],
      ["warning", "Sync Stiller Betrieb: seit über 24 Stunden nichts empfangen"],
    ]);
    expect(problems[2]?.href).toBe("/betreiber/sync#muster");
  });

  it("gesperrte Betriebe und Betriebe ohne Sync melden nichts", () => {
    const silent = run({ createdAt: minutesAgo(48 * 60) });
    expect(
      collectProblems({
        ...ok,
        tenants: [tenant([silent], { status: "suspended" }), tenant([], { slug: "ohne" })],
      }),
    ).toEqual([]);
  });

  it("Jobs nicht erreichbar ist ein Fehler; abgeschaltet meldet nur die Systemprüfung", () => {
    expect(collectProblems({ ...ok, jobs: { state: "disabled" }, tenants: [] })).toEqual([]);
    expect(collectProblems({ ...ok, jobs: { state: "unavailable" }, tenants: [] })[0]?.tone).toBe("error");
  });
});

describe("configChecks", () => {
  const facts: ConfigFacts = {
    production: true,
    jobsEnabled: true,
    storageDriver: "s3",
    mailTransport: "smtp",
    pushConfigured: true,
    alertWebhook: true,
    pingedJobs: 7,
    allJobs: 7,
    encryptionKey: true,
  };

  it("vollständig eingerichtet: alles ok", () => {
    expect(configChecks(facts).every((c) => c.health === "ok")).toBe(true);
  });

  it("in Produktion fehlt Zustellung oder Alarm: Warnung; lokal nur aus", () => {
    const missing = { ...facts, mailTransport: "log" as const, alertWebhook: false, jobsEnabled: false };
    const prod = configChecks(missing)
      .filter((c) => c.health === "warning")
      .map((c) => c.key);
    expect(prod).toEqual(["jobs", "mail", "alert"]);
    const dev = configChecks({ ...missing, production: false }).filter((c) => c.health === "warning");
    expect(dev).toEqual([]);
  });
});
