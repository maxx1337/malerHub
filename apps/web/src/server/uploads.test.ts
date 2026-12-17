import { describe, expect, it, vi } from "vitest";
import { IDEMPOTENCY_HEADER, OUTBOX_OWNER_HEADER } from "@/lib/outbox/protocol";

vi.mock("server-only", () => ({}));
const { readPhotoUpload, UPLOAD_LIMIT } = await import("./uploads");

const user = "00000000-0000-4000-8000-000000000104";
const key = "11111111-1111-4111-8111-111111111111";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

function request(fields: Record<string, string>, file?: Uint8Array) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  if (file) body.append("file", new Blob([file as BlobPart], { type: "image/jpeg" }), "foto.jpg");
  return new Request("http://localhost/api/test", {
    method: "POST",
    body,
    headers: { [IDEMPOTENCY_HEADER]: key, [OUTBOX_OWNER_HEADER]: user },
  });
}

describe("readPhotoUpload", () => {
  it("verlangt ein Foto, wenn es nicht optional ist", async () => {
    const result = await readPhotoUpload(request({ a: "1" }), user);
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(400);
  });

  it("optional: ohne Foto nur Felder, mit Foto weiter nur JPEG", async () => {
    expect(await readPhotoUpload(request({ a: "1" }), user, { optional: true })).toEqual({
      idempotencyKey: key,
      fields: { a: "1" },
      file: null,
    });
    const withPhoto = await readPhotoUpload(request({ a: "1" }, jpeg), user, { optional: true });
    expect(withPhoto).not.toBeInstanceOf(Response);
    expect((withPhoto as { file: Uint8Array }).file).toEqual(jpeg);
    const png = await readPhotoUpload(request({}, new Uint8Array([0x89, 0x50, 0x4e, 0x47])), user, {
      optional: true,
    });
    expect((png as Response).status).toBe(415);
  });

  it("begrenzt die Größe auch ohne Content-Length (gestreamter Body)", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Mehr als die Grenze, aber nie das Ganze auf einmal.
        if (sent++ < 20) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const req = new Request("http://localhost/api/test", {
      method: "POST",
      body: stream,
      headers: {
        [IDEMPOTENCY_HEADER]: key,
        [OUTBOX_OWNER_HEADER]: user,
        "content-type": "multipart/form-data; boundary=x",
      },
      duplex: "half",
    } as RequestInit);
    expect(req.headers.get("content-length")).toBeNull();
    const result = await readPhotoUpload(req, user, { optional: true });
    expect((result as Response).status).toBe(413);
    expect(sent).toBeLessThan(20);
  });

  it("Kontingent je Person: ab dem 61. Upload 429 mit Retry-After, andere Personen unberührt", async () => {
    const busy = "00000000-0000-4000-8000-0000000000b1";
    const calm = "00000000-0000-4000-8000-0000000000b2";
    const as = (owner: string) =>
      new Request("http://localhost/api/test", {
        method: "POST",
        body: (() => {
          const body = new FormData();
          body.append("file", new Blob([jpeg as BlobPart], { type: "image/jpeg" }), "foto.jpg");
          return body;
        })(),
        headers: { [IDEMPOTENCY_HEADER]: key, [OUTBOX_OWNER_HEADER]: owner },
      });
    for (let i = 0; i < UPLOAD_LIMIT.max; i++) {
      expect(await readPhotoUpload(as(busy), busy)).not.toBeInstanceOf(Response);
    }
    const limited = await readPhotoUpload(as(busy), busy);
    expect((limited as Response).status).toBe(429);
    expect(Number((limited as Response).headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await readPhotoUpload(as(calm), calm)).not.toBeInstanceOf(Response);
  });
});
