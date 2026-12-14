import { describe, expect, it } from "vitest";
import { assignableRoles, authorize, can, ForbiddenError } from "../src/permissions";

describe("authorize", () => {
  it("Büro darf einladen, Worker nicht", () => {
    expect(can({ role: "office" }, "invitations.create")).toBe(true);
    expect(() => authorize({ role: "worker" }, "invitations.create")).toThrow(ForbiddenError);
  });

  it("Audit-Log nur Admin (keine Auswertung durch Geschäftsführung)", () => {
    expect(can({ role: "admin" }, "audit.view")).toBe(true);
    expect(can({ role: "management" }, "audit.view")).toBe(false);
  });

  it("Führerscheinfotos prüfen nur Admin/Büro; Geschäftsführung sieht nur die Übersicht", () => {
    expect(can({ role: "office" }, "license.review")).toBe(true);
    expect(can({ role: "management" }, "license.review")).toBe(false);
    expect(can({ role: "management" }, "license.view")).toBe(true);
    expect(can({ role: "worker" }, "license.view")).toBe(false);
  });

  it("Büro kann keine Admin-Rolle vergeben", () => {
    expect(assignableRoles({ role: "office" })).not.toContain("admin");
    expect(assignableRoles({ role: "admin" })).toContain("admin");
    expect(assignableRoles({ role: "worker" })).toEqual([]);
  });
});
