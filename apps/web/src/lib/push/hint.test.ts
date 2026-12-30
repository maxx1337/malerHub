import { afterEach, describe, expect, it, vi } from "vitest";
import { pushHintFor, readPushHintAnswer, savePushHintAnswer } from "./hint";

afterEach(() => vi.unstubAllGlobals());

describe("pushHintFor", () => {
  it("fragt beim ersten Öffnen im Dialog, nach „Später“ bleibt die Karte", () => {
    expect(pushHintFor(true, null)).toBe("dialog");
    expect(pushHintFor(true, "later")).toBe("card");
  });

  it("zeigt nach dem Ausblenden nichts mehr", () => {
    expect(pushHintFor(true, "hidden")).toBeNull();
  });

  it("zeigt nichts, wenn Push schon an, blockiert oder nicht möglich ist", () => {
    for (const answer of [null, "later", "hidden"] as const) expect(pushHintFor(false, answer)).toBeNull();
  });
});

describe("Antwort auf dem Gerät", () => {
  it("gilt je Person und lässt sich vergessen", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    savePushHintAnswer("a", "later");
    expect(readPushHintAnswer("a")).toBe("later");
    expect(readPushHintAnswer("b")).toBeNull();
    savePushHintAnswer("a", null);
    expect(readPushHintAnswer("a")).toBeNull();
  });

  it("fragt ohne Speicher nicht bei jedem Öffnen im Dialog", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("gesperrt");
      },
    });
    expect(readPushHintAnswer("a")).toBe("later");
  });
});
