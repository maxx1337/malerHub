import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { domainVerificationRecord } from "@malerhub/shared/custom-domain";

/** Zufälliger Wert für den TXT-Eintrag (kein Geheimnis, nur Nachweis der DNS-Hoheit). */
export function newVerificationToken(): string {
  return `malerhub-${randomBytes(18).toString("base64url")}`;
}

/**
 * Steht der Wert im TXT-Eintrag `_malerhub-verify.<host>`? DNS-Fehler (noch nicht angelegt,
 * nicht erreichbar) zählen als „nein“. `resolve` nur für Tests austauschbar.
 */
export async function hasVerificationRecord(
  host: string,
  token: string,
  resolve: (name: string) => Promise<string[][]> = resolveTxt,
): Promise<boolean> {
  try {
    const records = await resolve(domainVerificationRecord(host));
    // Lange TXT-Werte kommen in Stücken; ein Eintrag = verbundene Stücke.
    return records.some((chunks) => chunks.join("").trim() === token);
  } catch {
    return false;
  }
}
