/**
 * Host der Betreiber-Oberfläche aus OPERATOR_URL (ADR 0021); `undefined` = abgeschaltet.
 * Gemeinsam für proxy.ts und server/operator.ts (Gültigkeit prüft serverEnv() beim Start).
 */
const operatorHost = process.env.OPERATOR_URL ? URL.parse(process.env.OPERATOR_URL)?.host : undefined;

/** Kommt die Anfrage über den Betreiber-Host? (Host-Header, ohne Groß-/Kleinschreibung) */
export function isOperatorHost(hostHeader: string | null): boolean {
  return operatorHost !== undefined && hostHeader?.toLowerCase() === operatorHost;
}
