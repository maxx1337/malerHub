import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { toPushPayload } from "./subscription";

const source = readFileSync(fileURLToPath(new URL("../../../public/sw.js", import.meta.url)), "utf8");

/** Führt `sw.js` mit nachgestelltem `self` aus und liefert Symbol und Kennzeichen der gezeigten Benachrichtigung. */
async function shown(payload: string): Promise<{ icon: string; tag: string }> {
  const listeners = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn(async (_title: string, _options: { icon: string; tag: string }) => {});
  runInNewContext(source, {
    self: {
      addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
      registration: { showNotification },
      navigator: {},
    },
  });
  listeners.get("push")?.({ data: { json: () => JSON.parse(payload) }, waitUntil: () => {} });
  const options = showNotification.mock.calls[0]?.[1];
  return { icon: options?.icon ?? "", tag: options?.tag ?? "" };
}
const shownIcon = async (payload: string) => (await shown(payload)).icon;

describe("sw.js: Symbol der Benachrichtigung", () => {
  const message = { title: "T", body: "B", url: "/" };

  it("nimmt das Symbol aus dem Inhalt, sonst den Standard", async () => {
    const icon = "/api/branding/p/v/icon-192.png";
    expect(await shownIcon(toPushPayload({ ...message, icon }))).toBe(icon);
    expect(await shownIcon(toPushPayload(message))).toBe("/icons/icon-192.png");
  });

  it("lädt keine fremden Adressen", async () => {
    const icon = "https://evil.example/x.png";
    expect(await shownIcon(toPushPayload({ ...message, icon }))).toBe("/icons/icon-192.png");
  });
});

describe("sw.js: Kennzeichen der Benachrichtigung", () => {
  it("trennt Anlässe mit gleicher Seite, ohne Kennzeichen gilt die Seite", async () => {
    const message = { title: "T", body: "B", url: "/meldungen/alle" };
    expect((await shown(toPushPayload(message))).tag).toBe("/meldungen/alle");
    expect((await shown(toPushPayload({ ...message, tag: "reports-stale" }))).tag).toBe("reports-stale");
  });
});
