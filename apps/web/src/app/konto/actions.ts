"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { signOutOtherSessions } from "@/server/account";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";

/** Darstellung merken (ein Jahr, nur dieses Gerät). */
export async function setThemeAction(value: string): Promise<void> {
  await requireUser();
  const theme = parseTheme(value);
  const jar = await cookies();
  if (theme === "system") jar.delete(THEME_COOKIE);
  else
    jar.set(THEME_COOKIE, theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
}

export async function signOutOtherDevicesAction(): Promise<{ removed: number }> {
  const { ctx, sessionId } = await requireUser();
  const removed = await signOutOtherSessions(db(), ctx, sessionId);
  revalidatePath("/konto");
  return { removed };
}
