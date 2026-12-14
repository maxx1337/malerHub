import { createHash, randomBytes } from "node:crypto";

/** Gültigkeit eines Einladungslinks. */
export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

/** 256 Bit Zufall, URL-sicher. Wird nur einmal angezeigt, gespeichert wird der Hash. */
export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Grobe Formprüfung, bevor die Datenbank gefragt wird. */
export function isWellFormedInviteToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** Link zum Teilen (WhatsApp/QR). Token im Fragment: landet nie in Server-Logs oder Referer. */
export function inviteUrl(baseUrl: string, token: string, path = "/einladung"): string {
  return `${new URL(path, baseUrl).toString()}#${token}`;
}
