import { createHash } from "node:crypto";
import { type BrowserContext, type BrowserContextOptions, test as base } from "@playwright/test";
import { PHONES } from "./phones";

/**
 * Einziger Einstieg für E2E-Tests (Strukturtest `e2e-structure.test.ts`): immer aus `./fixtures`
 * importieren, nie direkt aus `@playwright/test`.
 *
 * Warum: Die Anmeldeschicht begrenzt z. B. `POST /invite/start` auf 10 Aufrufe je 5 Minuten und IP.
 * Alle Specs laufen seriell gegen einen Server; mit einer gemeinsamen IP reißt das Limit irgendwann.
 * Darum bekommt jeder Test und jeder weitere Kontext eine eigene Client-IP (`x-forwarded-for`).
 */
export * from "@playwright/test";

/** Test-IP aus dem Benchmark-Bereich 198.18.0.0/15 (RFC 2544, nie im öffentlichen Netz geroutet). */
export function testIp(testId: string, retry: number, index: number): string {
  const hash = createHash("sha256").update(`${testId}:${retry}:${index}`).digest();
  const n = hash.readUInt32BE(0) & 0x1ffff; // 17 Bit = /15
  return `198.${18 + (n >> 16)}.${(n >> 8) & 0xff}.${n & 0xff}`;
}

export type NewContext = (options?: BrowserContextOptions) => Promise<BrowserContext>;

export const test = base.extend<{ newContext: NewContext }>({
  // Standard-Kontext (`context`, `page`, `request`) mit eigener IP, vorhandene Header bleiben.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    await use({ ...extraHTTPHeaders, "x-forwarded-for": testIp(testInfo.testId, testInfo.retry, 0) });
  },

  // Weitere Kontexte im selben Test (z. B. zweites Handy), je mit eigener IP.
  newContext: async ({ browser }, use, testInfo) => {
    // Index 0 hat der Standard-Kontext, weitere Kontexte zählen ab 1.
    let index = 0;
    const created: BrowserContext[] = [];
    await use(async (options = {}) => {
      const ip = testIp(testInfo.testId, testInfo.retry, ++index);
      const context = await browser.newContext({
        ...options,
        extraHTTPHeaders: { ...options.extraHTTPHeaders, "x-forwarded-for": ip },
      });
      created.push(context);
      return context;
    });
    await Promise.all(created.map((c) => c.close().catch(() => undefined)));
  },
});

/** Geräte-Einstellungen des laufenden Projekts für zusätzliche Kontexte (Android oder iPhone). */
export function currentPhone() {
  return test.info().project.name === "iphone" ? PHONES.iphone : PHONES.android;
}
