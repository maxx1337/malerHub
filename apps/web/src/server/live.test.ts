import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createLiveBus } from "./live";

describe("createLiveBus", () => {
  it("meldet nur Empfänger desselben Betriebs", () => {
    const bus = createLiveBus();
    const a = vi.fn();
    const b = vi.fn();
    bus.subscribe("tenant-a", a);
    bus.subscribe("tenant-b", b);
    bus.publish("tenant-a", "reports");
    expect(a).toHaveBeenCalledWith("reports");
    expect(b).not.toHaveBeenCalled();
  });

  it("meldet nach dem Abmelden nichts mehr und übersteht Fehler eines Empfängers", () => {
    const bus = createLiveBus();
    const ok = vi.fn();
    const off = bus.subscribe("t", ok);
    bus.subscribe("t", () => {
      throw new Error("kaputt");
    });
    bus.publish("t", "license-check");
    expect(ok).toHaveBeenCalledTimes(1);
    off();
    bus.publish("t", "license-check");
    expect(ok).toHaveBeenCalledTimes(1);
  });
});

describe("createLiveBus: doppelte Abmeldung", () => {
  it("lässt Empfänger einer späteren Anmeldung unberührt", () => {
    const bus = createLiveBus();
    const off = bus.subscribe("t", vi.fn());
    off();
    const later = vi.fn();
    bus.subscribe("t", later);
    off();
    bus.publish("t", "reports");
    expect(later).toHaveBeenCalledTimes(1);
  });
});
