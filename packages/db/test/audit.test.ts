import { afterAll, beforeAll, expect, it } from "vitest";
import { writeAudit } from "../src/audit";
import { auditLog } from "../src/schema";
import { createTestDatabase, seedContext, type TestDatabase } from "../src/testing";

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

it("writeAudit schreibt einen Eintrag im Namen des Handelnden", async () => {
  const ctx = seedContext("aOffice");
  await t.app.withTenant(ctx, (tx) =>
    writeAudit(tx, ctx, { action: "view", entityType: "user", entityId: "x" }),
  );
  const rows = await t.app.withTenant(seedContext("aAdmin"), (tx) => tx.select().from(auditLog));
  expect(rows.some((r) => r.actorUserId === ctx.userId && r.action === "view")).toBe(true);
});
