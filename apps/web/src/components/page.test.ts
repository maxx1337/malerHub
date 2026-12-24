import { cookies } from "next/headers";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { getCurrentUser } from "@/server/session";
import { Page } from "./page";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));
vi.mock("@/server/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/nav", () => ({ navItems: vi.fn() }));
vi.mock("@/app/sign-out-button", () => ({ SignOutButton: () => null }));
vi.mock("./app-shell", () => ({ AppShell: () => null }));

describe("Seitenrahmen", () => {
  // Nach einem Verbindungsabbruch wirft `cookies()` (Next, `after()`), deshalb vor jeder Abfrage.
  it("liest Cookies, bevor er auf die Anmeldung wartet", () => {
    vi.mocked(getCurrentUser).mockReturnValue(new Promise(() => {}));
    const frame = Page({ title: "Seite", children: null }) as ReactElement<{ children: ReactNode }>;
    const Shell = frame.type as (props: { children: ReactNode }) => Promise<unknown>;
    void Shell(frame.props);
    expect(cookies).toHaveBeenCalled();
  });
});
