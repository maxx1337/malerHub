import { describe, expect, it } from "vitest";
import { IDEMPOTENCY_HEADER, OUTBOX_OWNER_HEADER } from "./protocol";
import { checkOutboxRequest } from "./server";

const user = "00000000-0000-4000-8000-000000000104";
const key = "11111111-1111-4111-8111-111111111111";
const headers = (h: Record<string, string>) => new Headers(h);

describe("checkOutboxRequest", () => {
  it("liefert den Idempotency-Key, wenn Besitzer und Sitzung passen", () => {
    expect(
      checkOutboxRequest(headers({ [IDEMPOTENCY_HEADER]: key, [OUTBOX_OWNER_HEADER]: user }), user),
    ).toEqual({
      idempotencyKey: key,
    });
  });

  it("400 ohne gültigen Key, 409 bei fremdem Besitzer", () => {
    expect(checkOutboxRequest(headers({ [OUTBOX_OWNER_HEADER]: user }), user)).toEqual({ status: 400 });
    expect(
      checkOutboxRequest(headers({ [IDEMPOTENCY_HEADER]: key, [OUTBOX_OWNER_HEADER]: "x" }), user),
    ).toEqual({
      status: 409,
    });
  });
});
