import { operators } from "@malerhub/db";
import { createTestDatabase, queryRows, SEED, type TestDatabase } from "@malerhub/db/testing";
import { serializeSignedCookie } from "better-call";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { consumeOperatorInvite, createOperatorAuth, findOperatorInvite } from "../src/operator";
import { createAuth } from "../src/server";
import { hashInviteToken, INVITE_TTL_MS, newInviteToken } from "../src/tokens";

const BASE = "http://betreiber.localhost:3000";
const SECRET = "test-secret-nur-fuer-tests-mindestens-32-zeichen";
let t: TestDatabase;
let auth: ReturnType<typeof createOperatorAuth>;
let operatorId: string;

/** Wie `pnpm auth:operator`: Einladung setzen, Klartext-Token zurück. */
async function newInvite(expiresInMs = INVITE_TTL_MS): Promise<string> {
  const token = newInviteToken();
  await t.owner
    .update(operators)
    .set({ inviteTokenHash: hashInviteToken(token), inviteExpiresAt: new Date(Date.now() + expiresInMs) })
    .where(eq(operators.id, operatorId));
  return token;
}

const request = (path: string, init: RequestInit = {}) =>
  auth.handler(
    new Request(`${BASE}/api/betreiber/auth${path}`, { ...init, headers: { origin: BASE, ...init.headers } }),
  );

beforeAll(async () => {
  t = await createTestDatabase();
  auth = createOperatorAuth({ authDb: t.auth, baseUrl: BASE, secret: SECRET, production: false });
  const [op] = await t.owner.insert(operators).values({ displayName: "Otto Betreiber" }).returning();
  operatorId = op?.id ?? "";
});
afterAll(async () => {
  await t?.close();
});

describe("Betreiber-Einladung", () => {
  it("einmalig, nur für diesen Betreiber, abgelaufen ungültig", async () => {
    const token = await newInvite();
    expect(await findOperatorInvite(t.auth, token)).toEqual({
      userId: operatorId,
      displayName: "Otto Betreiber",
    });
    expect(await consumeOperatorInvite(t.auth, token, SEED.users.aAdmin.id)).toBe(false);
    expect(await consumeOperatorInvite(t.auth, token, operatorId)).toBe(true);
    expect(await consumeOperatorInvite(t.auth, token, operatorId)).toBe(false);
    expect(await findOperatorInvite(t.auth, await newInvite(-1000))).toBeNull();
  });

  it("gesperrter Betreiber: keine Einladung, keine Sitzung", async () => {
    const token = await newInvite();
    await t.owner.update(operators).set({ status: "disabled" }).where(eq(operators.id, operatorId));
    try {
      expect(await findOperatorInvite(t.auth, token)).toBeNull();
      const ctx = await auth.$context;
      expect(await ctx.internalAdapter.createSession(operatorId)).toBeNull();
    } finally {
      await t.owner.update(operators).set({ status: "active" }).where(eq(operators.id, operatorId));
    }
  });

  it("Einladung starten → eigenes Cookie, Passkey-Optionen für den Betreiber-Host", async () => {
    const token = await newInvite();
    const res = await request("/invite/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^malerhub-op\.invite=/);
    const cookie = setCookie.split(";")[0] ?? "";
    const opts = await request("/passkey/generate-register-options", { headers: { cookie } });
    expect(opts.status).toBe(200);
    const body = (await opts.json()) as { user: { name: string }; rp: { id: string } };
    expect(body.rp.id).toBe("betreiber.localhost");
    expect(body.user.name).toBe("Otto Betreiber");
  });

  it("Einladungen von Mitarbeitenden gelten hier nicht (und umgekehrt)", async () => {
    const appAuth = createAuth({
      authDb: t.auth,
      baseUrl: "http://localhost:3000",
      secret: SECRET,
      production: false,
    });
    const token = await newInvite();
    const res = await appAuth.handler(
      new Request("http://localhost:3000/api/auth/invite/start", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ token }),
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("Betreiber-Sitzung", () => {
  it("8 Stunden, ohne IP/Browserkennung, App-Cookie gilt nicht", async () => {
    const ctx = await auth.$context;
    const created = await ctx.internalAdapter.createSession(operatorId);
    const rows = await queryRows<{ expires_at: Date; ip_address: string | null }>(
      t.owner,
      sql`select expires_at, ip_address from operator_sessions where token = ${created?.token ?? ""}`,
    );
    const hours = (new Date(rows[0]?.expires_at ?? 0).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(7.9);
    expect(hours).toBeLessThanOrEqual(8);
    expect(rows[0]?.ip_address).toBeNull();

    const cookie = await serializeSignedCookie("malerhub-op.session_token", created?.token ?? "", SECRET);
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user.id).toBe(operatorId);

    const appCookie = await serializeSignedCookie("malerhub.session_token", created?.token ?? "", SECRET);
    expect(await auth.api.getSession({ headers: new Headers({ cookie: appCookie }) })).toBeNull();
  });

  it("Passwort, Social-Login und Profiländerung sind abgeschaltet", async () => {
    for (const path of ["/sign-up/email", "/sign-in/social", "/update-user"]) {
      const res = await request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(res.status, path).toBe(404);
    }
  });
});
