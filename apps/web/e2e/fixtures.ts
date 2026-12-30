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

/**
 * Simulierte Kamera (`--use-fake-device-for-media-stream`): Chromium unter Windows verträgt keine
 * Auflösung über Full HD. Die App fragt 4K an (`camera-capture.tsx`, ideal); das Testgerät liefert dann
 * ein Bild mit 2x2 Pixeln und ist danach für den ganzen Browser verschwunden: jede weitere Aufnahme
 * scheitert mit „Keine Kamera gefunden“ (NotFoundError), auch in späteren Tests. Darum wird der Wunsch
 * (nur `ideal`, nur im Test) auf 1920x1080 begrenzt. Echte Handys und die App bleiben unverändert.
 */
const FAKE_CAMERA_LIMIT = `(() => {
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) return;
  const original = md.getUserMedia.bind(md);
  const cap = (value, max) =>
    value && typeof value === "object" && typeof value.ideal === "number"
      ? { ...value, ideal: Math.min(value.ideal, max) }
      : typeof value === "number"
        ? Math.min(value, max)
        : value;
  md.getUserMedia = (constraints) => {
    const video = constraints?.video;
    if (!video || typeof video !== "object") return original(constraints);
    return original({ ...constraints, video: { ...video, width: cap(video.width, 1920), height: cap(video.height, 1080) } });
  };
})();`;

/**
 * Die Startseite fragt per Dialog nach Benachrichtigungen (`push-prompt.tsx`), sobald der Browser sie noch
 * nicht entschieden hat, und verdeckt damit die Seite. Im Test gilt „nicht entschieden“ daher als blockiert.
 * Wer den Dialog braucht, erlaubt ihn mit `grantPermissions(["notifications"])` (`pwa.spec.ts`).
 */
const NO_PUSH_QUESTION = `(() => {
  if (!("Notification" in window)) return;
  const permission = Object.getOwnPropertyDescriptor(Notification, "permission");
  if (!permission?.get) return;
  Object.defineProperty(Notification, "permission", {
    ...permission,
    get() {
      const value = permission.get.call(Notification);
      return value === "default" ? "denied" : value;
    },
  });
})();`;

export type NewContext = (options?: BrowserContextOptions) => Promise<BrowserContext>;

export const test = base.extend<{ newContext: NewContext; fakeCameraLimit: undefined }>({
  // Für den Standard-Kontext (automatisch in jedem Test), weitere Kontexte siehe `newContext`.
  fakeCameraLimit: [
    async ({ context }, use) => {
      await context.addInitScript(FAKE_CAMERA_LIMIT);
      await context.addInitScript(NO_PUSH_QUESTION);
      await use(undefined);
    },
    { auto: true },
  ],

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
      await context.addInitScript(FAKE_CAMERA_LIMIT);
      await context.addInitScript(NO_PUSH_QUESTION);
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
