import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { toPushPayload } from "./subscription";

const source = readFileSync(fileURLToPath(new URL("../../../public/sw.js", import.meta.url)), "utf8");

/** Führt `sw.js` mit nachgestelltem `self` aus und liefert das Symbol der gezeigten Benachrichtigung. */
async function shownIcon(payload: string): Promise<string> {
  const listeners = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn(async (_title: string, _options: { icon: string }) => {});
  runInNewContext(source, {
    self: {
      addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
      registration: { showNotification },
      navigator: {},
    },
  });
  listeners.get("push")?.({ data: { json: () => JSON.parse(payload) }, waitUntil: () => {} });
  return showNotification.mock.calls[0]?.[1].icon ?? "";
}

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
