import { type NextRequest, NextResponse } from "next/server";
import { buildCsp, newNonce } from "@/lib/csp";
import { isOperatorHost } from "@/lib/operator-host";
import { PACKAGE_PATH } from "@/modules/training/domain";

/**
 * Trennt Betreiber-Oberfläche und App nach Host (ADR 0021):
 * `/betreiber` und `/api/betreiber` gibt es nur auf dem Host von OPERATOR_URL,
 * und dort gibt es nichts anderes. Ohne OPERATOR_URL ist die Oberfläche aus.
 * Statische Dateien von Next (`/_next/static`) laufen nicht durch den Proxy.
 * Außerdem setzt der Proxy die Content-Security-Policy mit Nonce pro Anfrage (lib/csp.ts).
 * Seiten müssen dynamisch gerendert werden, damit der Nonce eingefügt wird.
 */
function isOperatorPath(pathname: string): boolean {
  return /^\/(api\/)?betreiber(\/|$)/.test(pathname);
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const onOperatorHost = isOperatorHost(request.headers.get("host"));
  // Lernpakete bringen ihre eigene, strengere CSP mit (`packageCsp`), hier käme sonst eine zweite dazu.
  if (!onOperatorHost && pathname.startsWith(`${PACKAGE_PATH}/`)) return NextResponse.next();
  if (isOperatorPath(pathname) === onOperatorHost) {
    // Nonce-CSP: Next liest den Nonce aus dem Anfrage-Header und setzt ihn an eigene Skripte.
    const csp = buildCsp(newNonce(), process.env.NODE_ENV !== "production");
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("Content-Security-Policy", csp);
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", csp);
    return response;
  }
  if (onOperatorHost && pathname === "/") return NextResponse.redirect(new URL("/betreiber", request.url));
  return new NextResponse(null, { status: 404 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
