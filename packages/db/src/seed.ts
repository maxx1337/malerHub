/**
 * Generierte Testdaten: zwei Betriebe mit allen Rollen.
 * Ausschließlich erfundene Namen/Adressen (example.test). Niemals echte Daten.
 * Feste UUIDs, damit Tests und E2E stabil darauf verweisen können.
 */
import { auditLog, customers, licenseCheckSettings, type RoleKey, sites, tenants, users } from "./schema";
import type { AnyDatabase } from "./types";

const u = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;

export const SEED = {
  tenants: {
    a: { id: u(1), slug: "muster-maler", name: "Muster Malerbetrieb GmbH (Test)" },
    b: { id: u(2), slug: "beispiel-farbwerk", name: "Beispiel Farbwerk KG (Test)" },
  },
  users: {
    aAdmin: { id: u(101), tenant: "a", role: "admin", displayName: "Alex Admin" },
    aOffice: { id: u(102), tenant: "a", role: "office", displayName: "Bea Büro" },
    aManagement: { id: u(103), tenant: "a", role: "management", displayName: "Gerd Geschäftsführung" },
    aWorker1: { id: u(104), tenant: "a", role: "worker", displayName: "Willi Werker" },
    aWorker2: { id: u(105), tenant: "a", role: "worker", displayName: "Wanda Werkerin" },
    bAdmin: { id: u(201), tenant: "b", role: "admin", displayName: "Bodo Admin" },
    bOffice: { id: u(202), tenant: "b", role: "office", displayName: "Britta Büro" },
    bManagement: { id: u(203), tenant: "b", role: "management", displayName: "Boris Chef" },
    bWorker1: { id: u(204), tenant: "b", role: "worker", displayName: "Bernd Baustelle" },
  },
} as const satisfies {
  tenants: Record<string, { id: string; slug: string; name: string }>;
  users: Record<string, { id: string; tenant: "a" | "b"; role: RoleKey; displayName: string }>;
};

export type SeedUserKey = keyof typeof SEED.users;

/** Kontext für withTenant zu einem Seed-Benutzer. */
export function seedContext(key: SeedUserKey) {
  const user = SEED.users[key];
  return { tenantId: SEED.tenants[user.tenant].id, userId: user.id, role: user.role };
}

/** Läuft als Owner (ohne RLS-Kontext). Idempotent. */
export async function seed(db: AnyDatabase): Promise<void> {
  await db
    .insert(tenants)
    .values(
      Object.values(SEED.tenants).map((t) => ({
        ...t,
        settings: { modules: ["license-check", "reports", "announcements", "training"] },
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(users)
    .values(
      Object.entries(SEED.users).map(([key, usr]) => ({
        id: usr.id,
        tenantId: SEED.tenants[usr.tenant].id,
        roleKey: usr.role,
        displayName: usr.displayName,
        email: `${key.toLowerCase()}@example.test`,
      })),
    )
    .onConflictDoNothing();

  // Führerscheinkontrolle: zuständig ist das Büro (Standardwerte für Zeiträume).
  await db
    .insert(licenseCheckSettings)
    .values([
      { tenantId: SEED.tenants.a.id, responsibleUserId: SEED.users.aOffice.id },
      { tenantId: SEED.tenants.b.id, responsibleUserId: SEED.users.bOffice.id },
    ])
    .onConflictDoNothing();

  // Stammdaten wie aus WinWorker (erfunden; in Wirklichkeit legt sie der Übernahme-Job an).
  const a = SEED.tenants.a.id;
  const b = SEED.tenants.b.id;
  await db
    .insert(customers)
    .values([
      { tenantId: a, externalId: "seed-K1", name: "Wohnbau Beispiel GmbH" },
      { tenantId: a, externalId: "seed-K2", name: "Erika Mustermann" },
      { tenantId: b, externalId: "seed-K1", name: "Hausverwaltung Probe" },
    ])
    .onConflictDoNothing();
  await db
    .insert(sites)
    .values([
      {
        tenantId: a,
        externalId: "seed-S1",
        number: "2026-041",
        name: "Treppenhaus streichen",
        street: "Musterweg 12",
        postalCode: "12345",
        city: "Musterstadt",
        customerExternalId: "seed-K1",
        startDate: "2026-12-01",
      },
      {
        tenantId: a,
        externalId: "seed-S2",
        number: "2026-042",
        name: "Fassade Einfamilienhaus",
        street: "Beispielstraße 3",
        postalCode: "12346",
        city: "Beispielhausen",
        customerExternalId: "seed-K2",
        startDate: "2027-01-11",
        endDate: "2027-01-22",
      },
      {
        tenantId: a,
        externalId: "seed-S3",
        number: "2026-017",
        name: "Büroräume tapezieren",
        city: "Musterstadt",
        customerExternalId: "seed-K1",
        active: false,
      },
      {
        tenantId: b,
        externalId: "seed-S1",
        number: "B-100",
        name: "Wohnung renovieren",
        city: "Probedorf",
        customerExternalId: "seed-K1",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(auditLog)
    .values([
      {
        id: u(901),
        tenantId: SEED.tenants.a.id,
        actorUserId: SEED.users.aOffice.id,
        action: "create",
        entityType: "user",
        entityId: SEED.users.aWorker1.id,
      },
      {
        id: u(902),
        tenantId: SEED.tenants.b.id,
        actorUserId: SEED.users.bOffice.id,
        action: "create",
        entityType: "user",
        entityId: SEED.users.bWorker1.id,
      },
    ])
    .onConflictDoNothing();
}
