/**
 * Demo-Daten zum Durchklicken (`pnpm db:demo`, `pnpm dev --demo`). Ergänzt den Seed im Betrieb
 * `muster-maler` um realistische Abläufe: Mitarbeitende, Kunden, Baustellen, Meldungen (teils mit
 * Foto), Aushänge, Führerscheinkontrollen und Unterweisungen in allen Zuständen, WinWorker-Importläufe.
 * Betrieb B bleibt klein (zum Prüfen der Mandantentrennung).
 *
 * Ausschließlich erfundene Daten (example.test). Nie in Produktion. Idempotent: feste UUIDs,
 * vorhandene Zeilen bleiben unverändert. Zeitangaben relativ zu `now`, damit Zustände wie
 * „überfällig“ oder „läuft bald ab“ beim Laden stimmen.
 */

import { readFile } from "node:fs/promises";
import { berlinDay } from "@malerhub/shared/berlin";
import {
  DEMO_CUSTOMERS,
  DEMO_EMPLOYEES,
  DEMO_SITE_CONTACTS,
  DEMO_SITE_MATERIALS,
  demoAssignments,
  demoSiteItems,
  demoSites,
} from "@malerhub/shared/demo-data";
import { eq } from "drizzle-orm";
import {
  announcements,
  customers,
  employeeLinks,
  employees,
  importRuns,
  importStagingRows,
  licenseCheckPhotos,
  licenseChecks,
  licenseDrivers,
  type ReportKind,
  reports,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
  tenants,
  trainingAssignments,
  trainingQuestions,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
  users,
} from "./schema";
import { SEED } from "./seed";
import type { AnyDatabase } from "./types";

const u = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Fester Bereich der Demo-UUIDs (Seed nutzt 1–999). */
export const DEMO_ID_BASE = 10_000;
const id = (n: number) => u(DEMO_ID_BASE + n);

export const DEMO_PHOTOS = [
  "riss",
  "wasserfleck",
  "material",
  "kratzer",
  "fuehrerschein-vorne",
  "fuehrerschein-hinten",
] as const;
export type DemoPhoto = (typeof DEMO_PHOTOS)[number];

/** Liest ein Platzhalterbild aus `packages/db/demo-fotos`. */
export async function readDemoPhoto(name: DemoPhoto): Promise<Uint8Array> {
  return new Uint8Array(await readFile(new URL(`../demo-fotos/${name}.jpg`, import.meta.url)));
}

export interface DemoOptions {
  now?: Date;
  /**
   * Schreibt ein Foto in den Fotospeicher der App (Schlüssel wie bei echten Uploads). Ohne: Meldungen
   * und Kontrollen entstehen ohne Foto (z. B. bei `STORAGE_DRIVER=s3`).
   */
  putPhoto?: (key: string, data: Uint8Array) => Promise<void>;
}

export interface DemoSummary {
  users: number;
  reports: number;
  photos: number;
}

/** Heutiger Kalendertag in deutscher Zeit (`YYYY-MM-DD`). */
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** E-Mail aus dem Namen: „Sven Krüger“ → sven.krueger@example.test. */
export function demoEmail(firstName: string, lastName: string): string {
  const fold = (s: string) =>
    s
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]/g, "");
  return `${fold(firstName)}.${fold(lastName)}@example.test`;
}

/** Konto-IDs der Demo-Mitarbeitenden (Reihenfolge wie `DEMO_EMPLOYEES`). */
export const demoUserId = (index: number) => id(100 + index);

/** Läuft als Owner (ohne RLS-Kontext). Setzt den Seed voraus. */
export async function loadDemo(db: AnyDatabase, options: DemoOptions = {}): Promise<DemoSummary> {
  const now = options.now ?? new Date();
  const today = berlinDay(now);
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const tenantId = SEED.tenants.a.id;
  const [tenant] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId));
  if (!tenant) throw new Error("Seed fehlt: erst `pnpm db:seed` ausführen.");

  const office = SEED.users.aOffice;
  const worker = (i: number) => demoUserId(i);
  const summary: DemoSummary = { users: 0, reports: 0, photos: 0 };

  // --- Mitarbeitende (Baustelle) ---
  const insertedUsers = await db
    .insert(users)
    .values(
      DEMO_EMPLOYEES.map((e, i) => ({
        id: worker(i),
        tenantId,
        roleKey: "worker",
        displayName: `${e.firstName} ${e.lastName}`,
        email: demoEmail(e.firstName, e.lastName),
        status: e.active ? ("active" as const) : ("disabled" as const),
      })),
    )
    .onConflictDoNothing()
    .returning({ id: users.id });
  summary.users = insertedUsers.length;

  // --- Stammdaten wie aus WinWorker (dieselben wie im Mock-Sync) ---
  const siteRows = demoSites(today);
  await db
    .insert(customers)
    .values(DEMO_CUSTOMERS.map((c) => ({ tenantId, externalId: c.externalId, name: c.name })))
    .onConflictDoNothing();
  await db
    .insert(sites)
    .values(siteRows.map((s, i) => ({ id: id(200 + i), tenantId, ...s })))
    .onConflictDoNothing();
  // IDs der Baustellen (falls der Sync sie schon mit anderen IDs angelegt hat).
  const siteIds = new Map(
    (
      await db
        .select({ id: sites.id, externalId: sites.externalId })
        .from(sites)
        .where(eq(sites.tenantId, tenantId))
    ).map((s) => [s.externalId, s.id]),
  );
  const site = (externalId: string) => siteIds.get(externalId) ?? null;

  // --- Einteilung, Ansprechpartner, Leistungen, Material und Zuordnung der Konten (wie im Mock-Sync) ---
  await db
    .insert(employees)
    .values(DEMO_EMPLOYEES.map((e) => ({ tenantId, ...e })))
    .onConflictDoNothing();
  await db
    .insert(employeeLinks)
    .values(DEMO_EMPLOYEES.map((e, i) => ({ tenantId, userId: worker(i), employeeExternalId: e.externalId })))
    .onConflictDoNothing();
  const planned = demoAssignments(today);
  if (planned.length > 0) {
    await db
      .insert(siteAssignments)
      .values(planned.map((a) => ({ tenantId, ...a })))
      .onConflictDoNothing();
  }
  await db
    .insert(siteContacts)
    .values(DEMO_SITE_CONTACTS.map((c) => ({ tenantId, ...c })))
    .onConflictDoNothing();
  await db
    .insert(siteItems)
    .values(
      demoSiteItems().map((i) => ({
        tenantId,
        ...i,
        quantity: i.quantity === null ? null : String(i.quantity),
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(siteMaterials)
    .values(
      DEMO_SITE_MATERIALS.map((m) => ({
        tenantId,
        ...m,
        quantity: m.quantity === null ? null : String(m.quantity),
      })),
    )
    .onConflictDoNothing();

  // --- WinWorker-Importläufe (nur wenn der Betrieb noch keine hat, z. B. vom Mock-Sync) ---
  const existingRuns = await db
    .select({ id: importRuns.id })
    .from(importRuns)
    .where(eq(importRuns.tenantId, tenantId))
    .limit(1);
  if (existingRuns.length === 0) {
    const completedAt = ago(2 * HOUR);
    const runs = [
      { n: 300, entity: "customers" as const, rows: DEMO_CUSTOMERS, applied: true },
      { n: 301, entity: "sites" as const, rows: siteRows, applied: true },
      { n: 302, entity: "employees" as const, rows: DEMO_EMPLOYEES, applied: false },
    ];
    for (const run of runs) {
      await db.insert(importRuns).values({
        id: id(run.n),
        tenantId,
        runId: id(399),
        entity: run.entity,
        chunksTotal: 1,
        receivedChunks: [0],
        rowCount: run.rows.length,
        status: "complete",
        createdAt: completedAt,
        completedAt,
        appliedAt: run.applied ? completedAt : null,
      });
      await db.insert(importStagingRows).values(
        run.rows.map((r) => ({
          tenantId,
          importRunId: id(run.n),
          externalId: r.externalId,
          data: { ...r } as Record<string, unknown>,
        })),
      );
    }
    // Zurückgehalten: neuer Stand mit nur 3 von 15 Mitarbeitenden (Admin prüft unter „WinWorker-Importe“).
    const heldAt = ago(20 * 60_000);
    const heldRows = DEMO_EMPLOYEES.slice(0, 3);
    await db.insert(importRuns).values({
      id: id(303),
      tenantId,
      runId: id(398),
      entity: "employees",
      chunksTotal: 1,
      receivedChunks: [0],
      rowCount: heldRows.length,
      status: "held",
      createdAt: heldAt,
      completedAt: heldAt,
    });
    await db.insert(importStagingRows).values(
      heldRows.map((r) => ({
        tenantId,
        importRunId: id(303),
        externalId: r.externalId,
        data: { ...r } as Record<string, unknown>,
      })),
    );
  }

  const putPhoto = async (key: string, photo: DemoPhoto) => {
    if (!options.putPhoto) return null;
    const data = await readDemoPhoto(photo);
    await options.putPhoto(key, data);
    summary.photos += 1;
    return { key, byteSize: data.byteLength };
  };

  // --- Meldungen ---
  interface DemoReport {
    n: number;
    kind: ReportKind;
    siteExternalId: string | null;
    createdBy: string;
    text: string;
    createdAgo: number;
    photo?: DemoPhoto;
    done?: { ago: number; reply?: string };
  }
  const willi = SEED.users.aWorker1.id;
  const wanda = SEED.users.aWorker2.id;
  const demoReports: DemoReport[] = [
    {
      n: 400,
      kind: "defect",
      siteExternalId: "B2000",
      createdBy: worker(0),
      text: "Riss im Putz im 2. OG neben der Wohnungstür, ca. 40 cm lang. Vor dem Streichen spachteln?",
      createdAgo: 2 * HOUR,
      photo: "riss",
    },
    {
      n: 401,
      kind: "damage",
      siteExternalId: "B2002",
      createdBy: worker(1),
      text: "Wasserfleck an der Decke im Bad, wirkt frisch. Kundin ist informiert, wir streichen dort erst mal nicht.",
      createdAgo: DAY,
      photo: "wasserfleck",
    },
    {
      n: 402,
      kind: "material",
      siteExternalId: "B2001",
      createdBy: worker(2),
      text: "Dispersionsfarbe weiß geht zur Neige, noch ca. 2 Eimer. Bitte bis Donnerstag 6 Eimer nachliefern.",
      createdAgo: 5 * HOUR,
      photo: "material",
    },
    {
      n: 403,
      kind: "defect",
      siteExternalId: "B2003",
      createdBy: willi,
      text: "Türzarge im Behandlungsraum 2 hat Lackabplatzer. Ausbessern ist nicht im Auftrag, bitte mit Kunde klären.",
      createdAgo: 4 * HOUR,
      photo: "kratzer",
    },
    {
      n: 404,
      kind: "other",
      siteExternalId: "B2004",
      createdBy: worker(3),
      text: "Halle ist erst ab 8 Uhr offen. Schlüssel gibt es beim Pförtner, bitte im Auftrag vermerken.",
      createdAgo: 3 * DAY,
    },
    {
      n: 405,
      kind: "material",
      siteExternalId: null,
      createdBy: worker(4),
      text: "Lager: Abdeckfolie 4 x 5 m ist aus, Malerkrepp 30 mm nur noch 3 Rollen.",
      createdAgo: DAY + 3 * HOUR,
    },
    {
      n: 406,
      kind: "damage",
      siteExternalId: "B2005",
      createdBy: wanda,
      text: "Leiter ist beim Aufbau umgekippt, Delle im Hallenboden (ca. 2 cm). Niemand verletzt.",
      createdAgo: 30 * 60_000,
    },
    {
      n: 407,
      kind: "damage",
      siteExternalId: "B2000",
      createdBy: willi,
      text: "Treppengeländer im EG beim Abkleben verkratzt.",
      createdAgo: 6 * DAY,
      done: {
        ago: 5 * DAY,
        reply: "Danke für die Meldung. Hausverwaltung ist informiert, wird mit ausgebessert.",
      },
    },
    {
      n: 408,
      kind: "material",
      siteExternalId: "B2005",
      createdBy: worker(6),
      text: "Für die Turnhalle fehlen 2 Rollen Malervlies und Fugenacryl weiß.",
      createdAgo: 4 * DAY,
      done: { ago: 4 * DAY - 3 * HOUR, reply: "Wird morgen um 7 Uhr direkt an die Turnhalle geliefert." },
    },
    {
      n: 409,
      kind: "defect",
      siteExternalId: "B2001",
      createdBy: worker(7),
      text: "Gerüst an der Nordseite steht schief, Gerüstbauer sollte nachsehen.",
      createdAgo: 9 * DAY,
      done: { ago: 8 * DAY },
    },
    {
      n: 410,
      kind: "other",
      siteExternalId: "B2011",
      createdBy: worker(8),
      text: "Restfarbe aus dem Bürotrakt steht im Keller der Gemeinde, bitte abholen lassen.",
      createdAgo: 40 * DAY,
      done: { ago: 39 * DAY, reply: "Ist abgeholt." },
    },
  ];
  for (const r of demoReports) {
    const reportId = id(r.n);
    const [existing] = await db.select({ id: reports.id }).from(reports).where(eq(reports.id, reportId));
    if (existing) continue;
    const createdAt = ago(r.createdAgo);
    const doneAt = r.done ? ago(r.done.ago) : null;
    const photo = r.photo ? await putPhoto(`reports/${tenantId}/${reportId}.jpg`, r.photo) : null;
    await db.insert(reports).values({
      id: reportId,
      tenantId,
      siteId: r.siteExternalId ? site(r.siteExternalId) : null,
      kind: r.kind,
      text: r.text,
      createdBy: r.createdBy,
      status: doneAt ? "done" : "open",
      photoKey: photo?.key ?? null,
      photoByteSize: photo?.byteSize ?? null,
      idempotencyKey: id(r.n + 100),
      // Als schon benachrichtigt markiert: beim Start der Jobs keine Push-Flut.
      notifiedAt: createdAt,
      doneAt,
      reply: r.done?.reply ?? null,
      doneNotifiedAt: doneAt,
      createdAt,
      updatedAt: doneAt ?? createdAt,
    });
    summary.reports += 1;
  }

  // --- Aushänge ---
  await db
    .insert(announcements)
    .values(
      [
        {
          n: 600,
          title: "Betriebsurlaub zwischen den Jahren",
          body: "Vom **24.12. bis einschließlich 1.1.** ist der Betrieb geschlossen.\n\n## Bitte bis 23.12. erledigen\n\n- Baustellen aufräumen\n- Werkzeug ins Lager bringen\n\nNotdienst: Büro-Handy.",
          pinned: true,
          expiresOn: addDays(today, 16),
          createdAgo: 5 * DAY,
        },
        {
          n: 601,
          title: "Unterweisung Arbeitsschutz am Montag",
          body: "Am Montag um 7 Uhr im Lager: jährliche Unterweisung Leitern und Gerüste, ca. 45 Minuten. Danach geht es normal auf die Baustellen.",
          pinned: false,
          expiresOn: addDays(today, 4),
          createdAgo: 2 * DAY,
        },
        {
          n: 602,
          title: "Neue Ausgabezeiten im Lager",
          body: "Material gibt es ab sofort Mo–Fr von 6:30 bis 7:30 Uhr und von 15:30 bis 16:30 Uhr. Außerhalb bitte vorher im Büro melden.",
          pinned: false,
          expiresOn: null,
          createdAgo: 12 * DAY,
        },
        {
          n: 603,
          title: "Heute Abholung Altfarben",
          body: "Die Altfarben im Lager werden heute abgeholt. Volle Eimer bitte bis 12 Uhr an die Rampe stellen.",
          pinned: false,
          expiresOn: today,
          createdAgo: 20 * HOUR,
        },
        {
          n: 604,
          title: "Neuer Transporter ist da",
          body: "Der neue Transporter (Kennzeichen am Schlüsselbrett) steht ab sofort auf dem Hof. Fahrtenbuch liegt im Handschuhfach.",
          pinned: false,
          expiresOn: null,
          createdAgo: 30 * DAY,
        },
      ].map((a) => ({
        id: id(a.n),
        tenantId,
        title: a.title,
        body: a.body,
        pinned: a.pinned,
        expiresOn: a.expiresOn,
        notifiedAt: ago(a.createdAgo),
        createdAt: ago(a.createdAgo),
        updatedAt: ago(a.createdAgo),
      })),
    )
    .onConflictDoNothing();

  // --- Führerscheinkontrolle ---
  const drivers: { n: number; userId: string; classes: string[] }[] = [
    { n: 700, userId: worker(0), classes: ["B", "BE"] },
    { n: 701, userId: worker(1), classes: ["B"] },
    { n: 702, userId: worker(2), classes: ["B", "C1"] },
    { n: 703, userId: worker(3), classes: ["B", "BE"] },
    { n: 704, userId: worker(4), classes: ["B"] },
    { n: 705, userId: worker(5), classes: ["B"] },
    { n: 706, userId: worker(6), classes: ["B", "BE"] },
    { n: 707, userId: worker(7), classes: ["B", "BE"] },
    { n: 708, userId: willi, classes: ["B"] },
    // Das Büro fährt selbst: eigener Stand steht oben auf der Seite.
    { n: 709, userId: office.id, classes: ["B"] },
  ];
  await db
    .insert(licenseDrivers)
    .values(drivers.map((d) => ({ id: id(d.n), tenantId, userId: d.userId, requiredClasses: d.classes })))
    .onConflictDoNothing();

  const approved = (checkedDaysAgo: number, classes: string[], expiresOn: string | null) => ({
    status: "approved" as const,
    checkedOn: addDays(today, -checkedDaysAgo),
    reviewerUserId: office.id,
    reviewerName: office.displayName,
    licenseClasses: classes,
    licenseExpiresOn: expiresOn,
  });
  const checks = [
    // Geprüft, unbefristet.
    { n: 800, userId: worker(0), createdAgo: 32 * DAY, ...approved(30, ["B", "BE"], null) },
    // Geprüft, Führerschein läuft in 20 Tagen ab.
    { n: 801, userId: worker(1), createdAgo: 62 * DAY, ...approved(60, ["B"], addDays(today, 20)) },
    // Neu angefordert, noch keine Fotos.
    { n: 802, userId: worker(2), createdAgo: DAY },
    // Erste Erinnerung verschickt.
    { n: 803, userId: worker(3), createdAgo: 5 * DAY, firstReminderAt: ago(2 * DAY) },
    // Überfällig, an das Büro eskaliert.
    {
      n: 804,
      userId: worker(4),
      createdAgo: 12 * DAY,
      firstReminderAt: ago(9 * DAY),
      secondReminderAt: ago(5 * DAY),
      escalatedAt: ago(2 * DAY),
    },
    // Abgelehnt: neue Fotos nötig.
    {
      n: 805,
      userId: worker(5),
      createdAgo: 2 * DAY,
      rejectionReason: "Rückseite ist unscharf. Bitte bei Tageslicht neu fotografieren.",
      rejectedAt: ago(DAY),
      rejectionNotifiedAt: ago(DAY),
    },
    // Eingereicht: Fotos liegen vor, Büro muss prüfen.
    { n: 806, userId: worker(6), createdAgo: 3 * DAY },
    // Geprüft, aber Klasse BE fehlt.
    { n: 807, userId: worker(7), createdAgo: 11 * DAY, ...approved(10, ["B"], addDays(today, 3650)) },
    // Willi: alte Prüfung abgelaufen, neue Kontrolle offen (zum Ausprobieren mit dem Worker-Konto).
    { n: 808, userId: willi, createdAgo: 200 * DAY, ...approved(198, ["B"], null) },
    { n: 809, userId: willi, createdAgo: 2 * DAY },
    // Büro: geprüft (von der Verwaltung, nicht von sich selbst).
    {
      n: 810,
      userId: office.id,
      createdAgo: 42 * DAY,
      ...approved(40, ["B"], addDays(today, 2400)),
      reviewerUserId: SEED.users.aAdmin.id,
      reviewerName: SEED.users.aAdmin.displayName,
    },
  ];
  for (const { n, createdAgo, ...c } of checks) {
    const [existing] = await db
      .select({ id: licenseChecks.id })
      .from(licenseChecks)
      .where(eq(licenseChecks.id, id(n)));
    if (existing) continue;
    const createdAt = ago(createdAgo);
    await db.insert(licenseChecks).values({
      id: id(n),
      tenantId,
      createdAt,
      notifiedAt: createdAt,
      updatedAt: createdAt,
      ...c,
    });
    if (n === 806) {
      for (const [side, photo, k] of [
        ["front", "fuehrerschein-vorne", 0],
        ["back", "fuehrerschein-hinten", 1],
      ] as const) {
        const photoId = id(900 + k);
        const stored = await putPhoto(`license-check/${tenantId}/${id(n)}/${photoId}.jpg`, photo);
        if (!stored) continue;
        await db.insert(licenseCheckPhotos).values({
          id: photoId,
          tenantId,
          checkId: id(n),
          userId: c.userId,
          side,
          storageKey: stored.key,
          byteSize: stored.byteSize,
          idempotencyKey: id(910 + k),
          createdAt: ago(DAY),
        });
      }
    }
  }

  // --- Sicherheitsunterweisung ---
  const topics = [
    {
      n: 1000,
      title: "Leitern und Tritte",
      hazardous: false,
      paperRequired: false,
      publishedAgo: 420 * DAY,
      body: "## Vor jeder Benutzung\n\n- Holme, Sprossen und Füße ansehen\n- Beschädigte Leitern nicht benutzen, im Büro melden\n\n## Aufstellen\n\n- Fester, ebener Boden\n- Anlegeleiter etwa im Winkel von **70 Grad**\n- Mindestens **1 Meter** über die Austrittsstelle hinaus",
      questions: [
        {
          text: "Was tun Sie mit einer beschädigten Leiter?",
          options: ["Vorsichtig benutzen", "Nicht benutzen und melden", "Mit Klebeband reparieren"],
          correct: [1],
          hint: "Beschädigte Leitern werden nie benutzt. Bitte im Büro melden.",
        },
        {
          text: "Was prüfen Sie vor dem Aufstellen?",
          options: ["Fester, ebener Boden", "Füße der Leiter", "Farbe der Leiter"],
          correct: [0, 1],
          hint: "Boden und Leiterfüße entscheiden, ob die Leiter sicher steht.",
        },
      ],
    },
    {
      n: 1001,
      title: "Umgang mit Lacken und Lösemitteln",
      hazardous: true,
      paperRequired: true,
      publishedAgo: 200 * DAY,
      body: "## Schützen\n\n- Räume gut lüften\n- Handschuhe und bei Spritzarbeiten Atemschutz tragen\n- Nicht essen, trinken oder rauchen\n\n## Im Notfall\n\n- Augen sofort mit Wasser spülen\n- Betriebsanweisung mitnehmen",
      questions: [
        {
          text: "Lack ist ins Auge gekommen. Was zuerst?",
          options: ["Abwarten", "Sofort mit Wasser spülen", "Augentropfen kaufen"],
          correct: [1],
          hint: "Sofort und lange mit Wasser spülen, dann ärztliche Hilfe holen.",
        },
      ],
    },
  ];
  await db
    .insert(trainingTopics)
    .values([
      ...topics.map((x) => ({
        id: id(x.n),
        tenantId,
        title: x.title,
        hazardous: x.hazardous,
        paperRequired: x.paperRequired,
        createdAt: ago(x.publishedAgo),
      })),
      // Noch nie veröffentlicht: Entwurf zum Ausprobieren.
      { id: id(1002), tenantId, title: "Arbeiten auf dem Gerüst", createdAt: ago(DAY) },
    ])
    .onConflictDoNothing();
  await db
    .insert(trainingVersions)
    .values([
      ...topics.map((x) => ({
        id: id(x.n + 10),
        tenantId,
        topicId: id(x.n),
        title: x.title,
        body: x.body,
        questions: x.questions,
        publishedAt: ago(x.publishedAgo),
        createdAt: ago(x.publishedAgo),
      })),
      {
        id: id(1012),
        tenantId,
        topicId: id(1002),
        title: "Arbeiten auf dem Gerüst",
        body: "- Gerüst nur nach Freigabe betreten\n- Nichts selbst umbauen",
      },
    ])
    .onConflictDoNothing();

  interface DemoTraining {
    n: number;
    userId: string;
    /** 0 = Leitern, 1 = Lacke. */
    topic: 0 | 1;
    dueIn: number;
    talkAgo?: number;
    passedAgo?: number;
    signedAgo?: number;
    paperFiled?: boolean;
  }
  const demoTrainings: DemoTraining[] = [
    // Offen, Termin in zwei Wochen (zum Ausprobieren mit dem Worker-Konto).
    { n: 1100, userId: willi, topic: 0, dueIn: 14 },
    { n: 1101, userId: wanda, topic: 0, dueIn: 14 },
    // Überfällig, noch nicht begonnen.
    { n: 1102, userId: worker(0), topic: 0, dueIn: -6 },
    // Bestanden, wartet auf das Gespräch.
    { n: 1103, userId: worker(1), topic: 0, dueIn: 5, passedAgo: 2 },
    // Gespräch bestätigt, nur die Unterschrift fehlt.
    { n: 1104, userId: worker(2), topic: 0, dueIn: 5, passedAgo: 3, talkAgo: 1 },
    // Gültig.
    { n: 1105, userId: worker(3), topic: 0, dueIn: -90, talkAgo: 100, passedAgo: 101, signedAgo: 100 },
    // Gültig, aber die unterschriebene Papierliste fehlt noch.
    { n: 1106, userId: worker(3), topic: 1, dueIn: -20, talkAgo: 30, passedAgo: 30, signedAgo: 30 },
    {
      n: 1107,
      userId: worker(6),
      topic: 1,
      dueIn: -20,
      talkAgo: 30,
      passedAgo: 31,
      signedAgo: 30,
      paperFiled: true,
    },
  ];
  for (const x of demoTrainings) {
    const topicId = id(1000 + x.topic);
    const [created] = await db
      .insert(trainingAssignments)
      .values({
        id: id(x.n),
        tenantId,
        userId: x.userId,
        topicId,
        dueOn: addDays(today, x.dueIn),
        dueSetAt: ago(150 * DAY),
        // Wie schon benachrichtigt: beim Start der Jobs keine Push-Flut.
        notifiedFor: addDays(today, x.dueIn),
        remindedFor: addDays(today, x.dueIn),
        createdAt: ago(150 * DAY),
      })
      .onConflictDoNothing()
      .returning({ id: trainingAssignments.id });
    if (!created) continue;
    const talkId = x.talkAgo === undefined ? null : id(x.n + 100);
    if (talkId && x.talkAgo !== undefined) {
      await db.insert(trainingTalks).values({
        id: talkId,
        tenantId,
        userId: x.userId,
        topicId,
        heldOn: addDays(today, -x.talkAgo),
        instructorUserId: office.id,
        instructorName: office.displayName,
        createdAt: ago(x.talkAgo * DAY),
      });
    }
    if (x.passedAgo !== undefined) {
      const signedAt = x.signedAgo === undefined ? null : ago(x.signedAgo * DAY);
      await db.insert(trainingRecords).values({
        id: id(x.n + 200),
        tenantId,
        userId: x.userId,
        topicId,
        versionId: id(1010 + x.topic),
        passedAt: ago(x.passedAgo * DAY),
        talkRequired: true,
        paperRequired: x.topic === 1,
        talkId: signedAt ? talkId : null,
        signedAt,
        signatureKind: signedAt ? "confirmed" : null,
        paperFiledOn: x.paperFiled && x.signedAgo !== undefined ? addDays(today, -x.signedAgo) : null,
        createdAt: ago(x.passedAgo * DAY),
      });
    }
  }
  await db
    .insert(trainingQuestions)
    .values({
      id: id(1400),
      tenantId,
      userId: worker(1),
      topicId: id(1000),
      body: "Darf ich die Anlegeleiter auch auf dem Kiesweg vor dem Haus aufstellen?",
      createdAt: ago(5 * HOUR),
    })
    .onConflictDoNothing();

  return summary;
}
