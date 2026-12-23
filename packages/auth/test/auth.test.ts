import { createTestDatabase, queryRows, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { serializeSignedCookie } from "better-call";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findVerifiedDomain } from "../src/domains";
import { consumeInvitation, createInvitation, findOpenInvitation } from "../src/invitations";
import { createAuth } from "../src/server";
import { tenantContextFromSession } from "../src/session";
import { hashInviteToken, INVITE_TTL_MS, inviteUrl } from "../src/tokens";

const BASE = "http://localhost:3000";
const SECRET = "test-secret-nur-fuer-tests-mindestens-32-zeichen";
let t: TestDatabase;
let auth: ReturnType<typeof createAuth>;

beforeAll(async () => {
  t = await createTestDatabase();
  auth = createAuth({ authDb: t.auth, baseUrl: BASE, secret: SECRET, production: false });
});
afterAll(async () => {
  await t?.close();
});

const invite = (userKey: keyof typeof SEED.users, by: "aOffice" | "aAdmin" = "aOffice", now?: Date) =>
  t.app.withTenant(seedContext(by), (tx) =>
    createInvitation(
      tx,
      { tenantId: SEED.tenants.a.id, userId: SEED.users[userKey].id, createdBy: SEED.users[by].id },
      now,
    ),
  );

describe("Einladungen", () => {
  it("speichert nur den Hash und ist 24 h gültig", async () => {
    const created = await invite("aWorker1");
    const rows = await queryRows<{ token_hash: string; expires_at: Date }>(
      t.owner,
      sql`select token_hash, expires_at from invitations where id = ${created.id}`,
    );
    expect(rows[0]?.token_hash).toBe(hashInviteToken(created.token));
    expect(rows[0]?.token_hash).not.toContain(created.token);
    expect(new Date(rows[0]?.expires_at ?? 0).getTime() - Date.now()).toBeGreaterThan(INVITE_TTL_MS - 60_000);
    expect(inviteUrl(BASE, created.token)).toBe(`${BASE}/einladung#${created.token}`);
  });

  it("neuer Link macht den alten ungültig", async () => {
    const first = await invite("aWorker2");
    const second = await invite("aWorker2");
    expect(await findOpenInvitation(t.auth, first.token)).toBeNull();
    expect((await findOpenInvitation(t.auth, second.token))?.displayName).toBe(
      SEED.users.aWorker2.displayName,
    );
  });

  it("ist einmalig und nur für die eingeladene Person", async () => {
    const created = await invite("aManagement");
    expect(await consumeInvitation(t.auth, created.token, SEED.users.aWorker1.id)).toBeNull();
    expect(await consumeInvitation(t.auth, created.token, SEED.users.aManagement.id)).not.toBeNull();
    expect(await consumeInvitation(t.auth, created.token, SEED.users.aManagement.id)).toBeNull();
    expect(await findOpenInvitation(t.auth, created.token)).toBeNull();
  });

  it("benutzte Einladungen bleiben als Nachweis erhalten", async () => {
    const created = await invite("aWorker2");
    await consumeInvitation(t.auth, created.token, SEED.users.aWorker2.id);
    await invite("aWorker2");
    const rows = await queryRows<{ used_at: Date | null }>(
      t.owner,
      sql`select used_at from invitations where id = ${created.id}`,
    );
    expect(rows[0]?.used_at).toBeTruthy();
  });

  it("abgelaufen ist ungültig; Unsinn wird gar nicht erst gesucht", async () => {
    const created = await invite("aWorker1", "aOffice", new Date(Date.now() - INVITE_TTL_MS - 1000));
    expect(await findOpenInvitation(t.auth, created.token)).toBeNull();
    expect(await findOpenInvitation(t.auth, "kurz")).toBeNull();
    expect(await findOpenInvitation(t.auth, null)).toBeNull();
  });

  it("gesperrte Person kann eine Einladung nicht einlösen", async () => {
    const created = await invite("aWorker1");
    await t.owner.execute(sql`update users set status = 'disabled' where id = ${SEED.users.aWorker1.id}`);
    try {
      expect(await findOpenInvitation(t.auth, created.token)).toBeNull();
    } finally {
      await t.owner.execute(sql`update users set status = 'active' where id = ${SEED.users.aWorker1.id}`);
    }
  });

  it("schreibt einen Audit-Eintrag ohne Inhalte", async () => {
    const created = await invite("aWorker1");
    const rows = await queryRows<{ details: Record<string, unknown> }>(
      t.owner,
      sql`select details from audit_log where entity_type = 'invitation' and entity_id = ${created.id}`,
    );
    expect(rows[0]?.details).toEqual({ userId: SEED.users.aWorker1.id });
  });
});

describe("Better Auth über auth_service", () => {
  it("verschachtelte Aufrufe nutzen dieselbe Transaktion (kein Deadlock bei Pool 1)", async () => {
    const same = await t.auth.withAuthService((outer) =>
      t.auth.withAuthService(async (inner) => inner === outer),
    );
    expect(same).toBe(true);
  });

  const request = (path: string, init: RequestInit = {}) =>
    auth.handler(
      new Request(`${BASE}/api/auth${path}`, { ...init, headers: { origin: BASE, ...init.headers } }),
    );

  it("Einladung starten setzt ein signiertes httpOnly-Cookie, Passkey-Optionen folgen", async () => {
    const created = await invite("aWorker1");
    const res = await request("/invite/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: created.token }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ displayName: SEED.users.aWorker1.displayName });
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/malerhub\.invite=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).not.toContain(`${created.token};`);

    const cookie = setCookie.split(";")[0] ?? "";
    const opts = await request("/passkey/generate-register-options", { headers: { cookie } });
    expect(opts.status).toBe(200);
    const body = (await opts.json()) as { user: { id: string; name: string }; rp: { id: string } };
    expect(body.rp.id).toBe("localhost");
    expect(body.user.name).toBe(SEED.users.aWorker1.displayName);
  });

  it("Einladung nennt Name und Bilder des Betriebs, aber keine Kontaktdaten", async () => {
    await t.owner.execute(
      sql`insert into tenant_branding (tenant_id, display_name, short_name, phone) values (${SEED.tenants.a.id}, 'Farbkiebitz', 'Kiebitz', '030 1')`,
    );
    try {
      const created = await invite("aWorker1");
      const res = await request("/invite/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: created.token }),
      });
      const body = (await res.json()) as { brand: Record<string, unknown> };
      expect(body.brand).toMatchObject({ displayName: "Farbkiebitz", shortName: "Kiebitz" });
      expect(body.brand).not.toHaveProperty("tenantId");
      expect(body.brand).not.toHaveProperty("phone");
    } finally {
      await t.owner.execute(sql`delete from tenant_branding where tenant_id = ${SEED.tenants.a.id}`);
    }
  });

  it("ungültige Einladung: 400, Passkey-Einrichtung ohne Cookie: abgelehnt", async () => {
    const bad = await request("/invite/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "x".repeat(43) }),
    });
    expect(bad.status).toBe(400);
    const opts = await request("/passkey/generate-register-options");
    expect(opts.status).toBe(401);
  });

  it("Passwort-Registrierung und Profiländerung sind abgeschaltet", async () => {
    for (const path of ["/sign-up/email", "/update-user"]) {
      const res = await request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(res.status, path).toBe(404);
    }
  });

  it("Sitzung: ohne IP/Browserkennung gespeichert, liefert TenantContext", async () => {
    const ctx = await auth.$context;
    const created = await ctx.internalAdapter.createSession(SEED.users.aOffice.id);
    expect(created).toBeTruthy();
    const rows = await queryRows<{ tenant_id: string; ip_address: string | null; user_agent: string | null }>(
      t.owner,
      sql`select tenant_id, ip_address, user_agent from sessions where token = ${created?.token ?? ""}`,
    );
    expect(rows).toEqual([{ tenant_id: SEED.tenants.a.id, ip_address: null, user_agent: null }]);

    const cookie = await serializeSignedCookie("malerhub.session_token", created?.token ?? "", SECRET);
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user.id).toBe(SEED.users.aOffice.id);
    expect(await tenantContextFromSession(t.app, session)).toEqual(seedContext("aOffice"));
  });

  it("gesperrte Person bekommt keine Sitzung und keinen Kontext", async () => {
    const ctx = await auth.$context;
    const live = await ctx.internalAdapter.createSession(SEED.users.bWorker1.id);
    await t.owner.execute(sql`update users set status = 'disabled' where id = ${SEED.users.bWorker1.id}`);
    try {
      expect(await ctx.internalAdapter.createSession(SEED.users.bWorker1.id)).toBeNull();
      const cookie = await serializeSignedCookie("malerhub.session_token", live?.token ?? "", SECRET);
      const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
      expect(await tenantContextFromSession(t.app, session)).toBeNull();
    } finally {
      await t.owner.execute(sql`update users set status = 'active' where id = ${SEED.users.bWorker1.id}`);
    }
  });

  it("eigene Adresse: nur bestätigte Domain zählt, Sitzung nur für den eigenen Betrieb", async () => {
    const A = SEED.tenants.a.id;
    await t.owner.execute(
      sql`insert into tenant_domains (tenant_id, hostname, verification_token) values (${A}, 'app.betrieb-a.test', 'x')`,
    );
    try {
      expect(await findVerifiedDomain(t.auth, "app.betrieb-a.test")).toBeNull();
      await t.owner.execute(sql`update tenant_domains set verified_at = now() where tenant_id = ${A}`);
      expect(await findVerifiedDomain(t.auth, "APP.Betrieb-A.test.")).toEqual({
        tenantId: A,
        hostname: "app.betrieb-a.test",
      });
      expect(await findVerifiedDomain(t.auth, "localhost:3000")).toBeNull();

      const onDomain = createAuth({
        authDb: t.auth,
        baseUrl: "https://app.betrieb-a.test",
        tenantId: A,
        secret: SECRET,
        production: false,
      });
      const ctx = await onDomain.$context;
      expect(await ctx.internalAdapter.createSession(SEED.users.aWorker1.id)).toBeTruthy();
      expect(await ctx.internalAdapter.createSession(SEED.users.bWorker1.id)).toBeNull();

      // Einladung eines anderen Betriebs gilt auf dieser Adresse nicht (Link bleibt unverbraucht).
      const inviteB = await t.app.withTenant(seedContext("bAdmin"), (tx) =>
        createInvitation(tx, {
          tenantId: SEED.tenants.b.id,
          userId: SEED.users.bWorker1.id,
          createdBy: SEED.users.bAdmin.id,
        }),
      );
      const start = (instance: typeof auth, origin: string) =>
        instance.handler(
          new Request(`${origin}/api/auth/invite/start`, {
            method: "POST",
            headers: { "content-type": "application/json", origin },
            body: JSON.stringify({ token: inviteB.token }),
          }),
        );
      expect((await start(onDomain, "https://app.betrieb-a.test")).status).toBe(400);
      expect((await start(auth, BASE)).status).toBe(200);
    } finally {
      await t.owner.execute(sql`delete from tenant_domains where tenant_id = ${A}`);
    }
  });
});
