import { describe, expect, it } from "vitest";
import {
  base64UrlToBytes,
  isAllowedPushEndpoint,
  pushSubscriptionSchema,
  toPushPayload,
} from "./subscription";

describe("isAllowedPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://web.push.apple.com/QK2",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://wns2-par02p.notify.windows.com/w/?token=x",
  ])("erlaubt %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/x",
    "https://user@fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com.example/x",
    "https://127.0.0.1/x",
    "https://localhost/x",
    "kein-url",
  ])("verbietet %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(false));
});

describe("pushSubscriptionSchema", () => {
  const valid = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  };
  it("prüft Endpunkt und Schlüssel", () => {
    expect(pushSubscriptionSchema.safeParse(valid).success).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ ...valid, endpoint: "https://intern.example/x" }).success).toBe(
      false,
    );
    expect(
      pushSubscriptionSchema.safeParse({ ...valid, keys: { ...valid.keys, p256dh: "kurz" } }).success,
    ).toBe(false);
  });
});

it("base64UrlToBytes dekodiert Base64url ohne Padding", () => {
  expect([...base64UrlToBytes("AQID_-8")]).toEqual([1, 2, 3, 255, 239]);
});

describe("toPushPayload", () => {
  it("schickt das Symbol des Betriebs mit, wenn es eines gibt", () => {
    const icon = "/api/branding/p/v/icon-192.png";
    expect(JSON.parse(toPushPayload({ title: "T", body: "B", url: "/", icon })).notification.icon).toBe(icon);
  });

  it("erzeugt Declarative Web Push mit Pfad und Badge als Zeichenkette", () => {
    expect(
      JSON.parse(toPushPayload({ title: "Neue Meldung", body: "Text", url: "/meldungen/alle", badge: 3 })),
    ).toEqual({
      web_push: 8030,
      notification: {
        title: "Neue Meldung",
        body: "Text",
        navigate: "/meldungen/alle",
        lang: "de",
        dir: "ltr",
        app_badge: "3",
      },
    });
  });

  it("ohne Badge kein app_badge, negative Werte werden 0", () => {
    const plain = JSON.parse(toPushPayload({ title: "T", body: "", url: "/" }));
    expect(plain.notification).not.toHaveProperty("app_badge");
    expect(
      JSON.parse(toPushPayload({ title: "T", body: "", url: "/", badge: -2 })).notification.app_badge,
    ).toBe("0");
  });
});
