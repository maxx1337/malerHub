import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { accounts, entraConfigs } from "@malerhub/db";
import { createTestDatabase, queryRows, SEED, type TestDatabase } from "@malerhub/db/testing";
import { eq, sql } from "drizzle-orm";
import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ENTRA_PROVIDER_ID } from "../src/entra";
import { encryptSecret, parseEncryptionKey } from "../src/secret-box";
import { createAuth } from "../src/server";

/*
 * Microsoft Entra wird durch einen lokalen Schein-Identitätsanbieter ersetzt
 * (Token-Endpunkt + JWKS). Geprüft wird der echte Ablauf inkl. Signatur,
 * Aussteller, Zielgruppe, Nonce, State-Cookie und Zuordnung im Betrieb.
 */
const BASE = "http://localhost:3000";
const SECRET = "test-secret-nur-fuer-tests-mindestens-32-zeichen";
const DIR_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const CLIENT_A = "client-a";
const KEY_B64 = randomBytes(32).toString("base64");

let t: TestDatabase;
let auth: ReturnType<typeof createAuth>;
let idp: Server;
let authority: string;
let signKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
/** Was der Schein-Anbieter beim nächsten Token-Abruf ins ID-Token schreibt. */
let nextClaims: (nonce: string) => JWTPayload;
let lastNonce = "";

beforeAll(async () => {
  t = await createTestDatabase();
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  signKey = privateKey;
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };

  idp = createServer(async (req, res) => {
    if (req.url?.endsWith("/discovery/v2.0/keys")) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (req.method === "POST" && req.url?.endsWith("/oauth2/v2.0/token")) {
      const idToken = await new SignJWT(nextClaims(lastNonce))
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(signKey);
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({ access_token: "at", token_type: "Bearer", expires_in: 3600, id_token: idToken }),
      );
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => idp.listen(0, "127.0.0.1", r));
  authority = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`;

  auth = createAuth({
    authDb: t.auth,
    baseUrl: BASE,
    secret: SECRET,
    production: false,
    entra: { encryptionKey: KEY_B64, authority },
  });
  await t.owner.insert(entraConfigs).values({
    tenantId: SEED.tenants.a.id,
    directoryId: DIR_A,
    clientId: CLIENT_A,
    clientSecretEnc: encryptSecret("client-secret-a", parseEncryptionKey(KEY_B64), SEED.tenants.a.id),
  });
});

afterAll(async () => {
  idp?.close();
  await t?.close();
});

beforeEach(async () => {
  await t.owner.delete(accounts);
  nextClaims = (nonce) => validClaims(nonce, { oid: "oid-office", email: "aoffice@example.test" });
});

const validClaims = (nonce: string, extra: JWTPayload): JWTPayload => ({
  iss: `${authority}/${DIR_A}/v2.0`,
  aud: CLIENT_A,
  tid: DIR_A,
  sub: `sub-${String(extra.oid ?? "x")}`,
  nonce,
  ...extra,
});

const cookieHeader = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

async function start(betrieb: string) {
  return auth.handler(
    new Request(`${BASE}/api/auth/entra/start`, {
      method: "POST",
      headers: { origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({ tenantSlug: betrieb }),
    }),
  );
}

/** Kompletter Ablauf; liefert das Weiterleitungsziel und gesetzte Cookies. */
async function login(betrieb = SEED.tenants.a.slug, opts: { nonce?: string } = {}) {
  const res = await start(betrieb);
  expect(res.status).toBe(200);
  const { url } = (await res.json()) as { url: string };
  const authorize = new URL(url);
  lastNonce = opts.nonce ?? authorize.searchParams.get("nonce") ?? "";
  const cb = new URL(`${BASE}/api/auth/entra/callback`);
  cb.searchParams.set("code", "code-123");
  cb.searchParams.set("state", authorize.searchParams.get("state") ?? "");
  const back = await auth.handler(new Request(cb, { headers: { cookie: cookieHeader(res) } }));
  return {
    status: back.status,
    location: back.headers.get("location") ?? "",
    setCookie: back.headers.getSetCookie(),
    authorize,
  };
}

describe("Microsoft Entra pro Betrieb", () => {
  it("Anmelde-URL zeigt auf das Verzeichnis des Betriebs, mit PKCE, Nonce, nur Basis-Scopes", async () => {
    const res = await start(SEED.tenants.a.slug);
    const { url } = (await res.json()) as { url: string };
    const u = new URL(url);
    expect(u.pathname).toBe(`/${DIR_A}/oauth2/v2.0/authorize`);
    expect(u.searchParams.get("client_id")).toBe(CLIENT_A);
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("nonce")).toBeTruthy();
    expect(u.searchParams.get("scope")).toBe("openid profile email");
    expect(u.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/entra/callback`);
    expect(url).not.toContain("client-secret-a");
  });

  it("Betrieb ohne Entra oder unbekannt: 400", async () => {
    expect((await start(SEED.tenants.b.slug)).status).toBe(400);
    expect((await start("gibt-es-nicht")).status).toBe(400);
  });

  it("erste Anmeldung verknüpft über die E-Mail im Betrieb, danach über die oid", async () => {
    const first = await login();
    expect(first.location).toBe(`${BASE}/`);
    expect(first.setCookie.some((c) => c.startsWith("malerhub.session_token="))).toBe(true);
    const rows = await t.owner
      .select({ userId: accounts.userId, accountId: accounts.accountId, token: accounts.accessToken })
      .from(accounts)
      .where(eq(accounts.providerId, ENTRA_PROVIDER_ID));
    expect(rows).toEqual([{ userId: SEED.users.aOffice.id, accountId: `${DIR_A}:oid-office`, token: null }]);

    // E-Mail geändert: Zuordnung bleibt über die oid.
    nextClaims = (nonce) => validClaims(nonce, { oid: "oid-office", email: "neu@example.test" });
    expect((await login()).location).toBe(`${BASE}/`);
  });

  it("schon verknüpfte Person: zweites Microsoft-Konto mit gleicher E-Mail wird nicht verknüpft", async () => {
    expect((await login()).location).toBe(`${BASE}/`);
    nextClaims = (nonce) => validClaims(nonce, { oid: "oid-zweit", email: "aoffice@example.test" });
    expect((await login()).location).toContain("fehler=kein-zugang");
    expect(await t.owner.select().from(accounts)).toHaveLength(1);
  });

  it("Person aus anderem Betrieb (gleiche E-Mail-Adresse wie dort) bekommt keinen Zugang", async () => {
    nextClaims = (nonce) => validClaims(nonce, { oid: "oid-x", email: "bworker1@example.test" });
    const r = await login();
    expect(r.location).toContain("fehler=kein-zugang");
    expect(r.setCookie.some((c) => c.startsWith("malerhub.session_token="))).toBe(false);
  });

  it("Gastkonto aus fremdem Verzeichnis wird nicht über die E-Mail verknüpft", async () => {
    nextClaims = (nonce) =>
      validClaims(nonce, {
        oid: "oid-gast",
        email: "aoffice@example.test",
        idp: "https://sts.windows.net/bbbbbbbb-0000-4000-8000-00000000000b/",
      });
    expect((await login()).location).toContain("fehler=kein-zugang");
    expect(await t.owner.select().from(accounts)).toHaveLength(0);
  });

  it("unbekannte E-Mail: kein Zugang, es wird niemand angelegt", async () => {
    const before = await queryRows<{ n: number }>(t.owner, sql`select count(*)::int as n from users`);
    nextClaims = (nonce) => validClaims(nonce, { oid: "oid-y", email: "fremd@example.test" });
    expect((await login()).location).toContain("fehler=kein-zugang");
    const after = await queryRows<{ n: number }>(t.owner, sql`select count(*)::int as n from users`);
    expect(after[0]?.n).toBe(before[0]?.n);
  });

  it("Token aus anderem Verzeichnis, falsche Zielgruppe oder falsche Nonce: abgelehnt", async () => {
    const other = "bbbbbbbb-0000-4000-8000-00000000000b";
    for (const claims of [
      (n: string) =>
        validClaims(n, {
          oid: "o",
          email: "aoffice@example.test",
          tid: other,
          iss: `${authority}/${other}/v2.0`,
        }),
      (n: string) => validClaims(n, { oid: "o", email: "aoffice@example.test", aud: "andere-app" }),
    ]) {
      nextClaims = claims;
      expect((await login()).location).toContain("fehler=microsoft");
    }
    nextClaims = (n) => validClaims(n, { oid: "o", email: "aoffice@example.test" });
    expect((await login(SEED.tenants.a.slug, { nonce: "falsch" })).location).toContain("fehler=microsoft");
    expect(await t.owner.select().from(accounts)).toHaveLength(0);
  });

  it("Rückleitung ohne passendes State-Cookie wird abgewiesen", async () => {
    const res = await start(SEED.tenants.a.slug);
    const { url } = (await res.json()) as { url: string };
    const cb = new URL(`${BASE}/api/auth/entra/callback`);
    cb.searchParams.set("code", "c");
    cb.searchParams.set("state", new URL(url).searchParams.get("state") ?? "");
    const back = await auth.handler(new Request(cb));
    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toContain("/anmelden");
    expect(back.headers.getSetCookie().some((c) => c.startsWith("malerhub.session_token="))).toBe(false);
  });
});
