import { describe, expect, it } from "vitest";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import { pushToSubscriptions } from "./job-push";

const sub = (userId: string, endpoint: string) => ({ userId, endpoint, p256dh: "p", auth: "a" });

/** Zählt nur, wie oft gelöscht wurde. Erscheinungsbild: Betrieb ohne eigenes Symbol. */
function fakeJobs() {
  const calls: string[] = [];
  const jobs = {
    withTenant: async (tenantId: string, fn: (tx: unknown) => unknown) =>
      fn({
        select: () => ({ from: async () => [] }),
        delete: () => ({ where: async () => calls.push(tenantId) }),
      }),
  } as unknown as JobsDatabase;
  return { jobs, calls };
}

describe("pushToSubscriptions", () => {
  it("bündelt gleiche Nachrichten und löscht nur bei ungültigen Abos", async () => {
    const sent: { body: string; endpoints: string[] }[] = [];
    const push: PushSender = async (subs, message) => {
      sent.push({ body: message.body, endpoints: subs.map((s) => s.endpoint) });
      return { sent: subs.length, expired: subs.filter((s) => s.endpoint === "alt").map((s) => s.endpoint) };
    };
    const { jobs, calls } = fakeJobs();
    const message = (userId: string) => ({ title: "T", body: userId === "c" ? "zwei" : "eins", url: "/" });
    const count = await pushToSubscriptions(
      push,
      jobs,
      "betrieb",
      [sub("a", "1"), sub("b", "alt"), sub("c", "3")],
      message,
    );
    expect(count).toBe(3);
    expect(sent).toEqual([
      { body: "eins", endpoints: ["1", "alt"] },
      { body: "zwei", endpoints: ["3"] },
    ]);
    expect(calls).toEqual(["betrieb"]);
  });

  it("ohne ungültige Abos wird nichts gelöscht", async () => {
    const { jobs, calls } = fakeJobs();
    const push: PushSender = async (subs) => ({ sent: subs.length, expired: [] });
    await pushToSubscriptions(push, jobs, "betrieb", [sub("a", "1")], () => ({
      title: "T",
      body: "b",
      url: "/",
    }));
    expect(calls).toEqual([]);
  });
});
