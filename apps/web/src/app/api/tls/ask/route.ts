import { isVerifiedDomain } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * TLS-Freigabe für Caddy (on-demand TLS, ADR 0022): 200 nur für bestätigte eigene Adressen,
 * sonst 404 – so bekommt kein fremder Hostname ein Zertifikat. Caddy fragt intern
 * (`http://web:3000/api/tls/ask?domain=…`); von außen sperrt der Caddyfile den Pfad.
 */
export async function GET(request: Request) {
  const domain = new URL(request.url).searchParams.get("domain") ?? "";
  return new Response(null, { status: (await isVerifiedDomain(domain)) ? 200 : 404 });
}
