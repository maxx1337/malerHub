import { openPhoto } from "@malerhub/shared/photo-crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "@/server/storage/types";
import { POST } from "./route";

const tenantId = "11111111-1111-4111-8111-111111111111";
const checkId = "22222222-2222-4222-8222-222222222222";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

const state = vi.hoisted(() => ({
  dataEncryptionKey: undefined as string | undefined,
  storage: undefined as unknown,
  recordPhoto: vi.fn(),
  trigger: vi.fn(async () => {}),
}));
vi.mock("@/server/env", () => ({ serverEnv: () => ({ DATA_ENCRYPTION_KEY: state.dataEncryptionKey }) }));
vi.mock("@/server/storage", () => ({ fileStorage: () => state.storage }));
vi.mock("@/server/db", () => ({ db: () => ({}) }));
vi.mock("@/server/jobs", () => ({ triggerLicenseCheckRun: state.trigger }));
vi.mock("@/server/live", () => ({ publishAfterResponse: () => {} }));
vi.mock("@/server/modules", () => ({ tenantModules: async () => ["license-check"] }));
vi.mock("@/server/session", () => ({
  getCurrentUser: async () => ({ ctx: { tenantId: "11111111-1111-4111-8111-111111111111", userId: "u" } }),
}));
vi.mock("@/server/uploads", () => ({
  checkUploadQuota: () => null,
  readPhotoUpload: async () => ({
    fields: { checkId: "22222222-2222-4222-8222-222222222222", side: "front" },
    file: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    idempotencyKey: "33333333-3333-4333-8333-333333333333",
  }),
}));
vi.mock("@/modules/license-check/jobs", () => ({
  storagePrefix: (id: string) => `license-check/${id}/`,
}));
vi.mock("@/modules/license-check/service", () => ({
  photoUploadTarget: async () => "ok",
  purgeDiscardedPhotos: async () => {},
  recordPhoto: state.recordPhoto,
}));

const upload = () => POST(new Request("http://localhost/api/fuehrerschein/fotos", { method: "POST" }));

describe("POST /api/fuehrerschein/fotos", () => {
  let storage: ReturnType<typeof createMemoryStorage>;
  beforeEach(() => {
    storage = createMemoryStorage();
    state.storage = storage;
    state.recordPhoto.mockReset().mockResolvedValue({ target: "ok", discardedKeys: [] });
  });

  it("speichert ohne Schlüssel nichts und antwortet 503, damit die Outbox das Foto behält", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    state.dataEncryptionKey = undefined;
    expect((await upload()).status).toBe(503);
    expect(storage.files.size).toBe(0);
    expect(state.recordPhoto).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("stößt den Job erst an, wenn die Fotos vollständig sind", async () => {
    state.dataEncryptionKey = Buffer.alloc(32, 3).toString("base64");
    state.trigger.mockClear();
    expect((await upload()).status).toBe(201);
    expect(state.trigger).not.toHaveBeenCalled();
    state.recordPhoto.mockResolvedValue({ target: "ok", discardedKeys: [], submitted: true });
    expect((await upload()).status).toBe(201);
    expect(state.trigger).toHaveBeenCalledOnce();
  });

  it("speichert das Foto nur verschlüsselt", async () => {
    const dataEncryptionKey = Buffer.alloc(32, 3).toString("base64");
    state.dataEncryptionKey = dataEncryptionKey;
    expect((await upload()).status).toBe(201);
    const [storageKey = "", file] = [...storage.files][0] ?? [];
    if (!file) throw new Error("nichts gespeichert");
    expect(storageKey.startsWith(`license-check/${tenantId}/${checkId}/`)).toBe(true);
    expect([...file.data]).not.toEqual([...jpeg]);
    expect([...openPhoto(file.data, { dataEncryptionKey, tenantId, storageKey })]).toEqual([...jpeg]);
  });
});
