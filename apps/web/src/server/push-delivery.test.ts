import { describe, expect, it, vi } from "vitest";
import { toPushPayload } from "@/lib/push/subscription";
import { deliverPush, type SendFn } from "./push-delivery";

const sub = (n: number) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: "p", auth: "a" });
const message = { title: "MalerHub", body: "Test", url: "/geraet" };

describe("deliverPush", () => {
  it("sendet an alle Abos und meldet abgelaufene (404/410)", async () => {
    const send = vi
      .fn<SendFn>()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce({ statusCode: 410 })
      .mockRejectedValueOnce({ statusCode: 404 })
      .mockRejectedValueOnce({ statusCode: 500 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await deliverPush([sub(1), sub(2), sub(3), sub(4)], message, send);

    expect(result).toEqual({ sent: 1, expired: [sub(2).endpoint, sub(3).endpoint] });
    expect(send).toHaveBeenCalledWith(
      { endpoint: sub(1).endpoint, keys: { p256dh: "p", auth: "a" } },
      toPushPayload(message),
    );
    // Log ohne Gerätekennung.
    expect(warn).toHaveBeenCalledWith("Push fehlgeschlagen (Status 500)");
    warn.mockRestore();
  });
});
