import { type NextRequest, NextResponse } from "next/server";

/**
 * Trennt Betreiber-Oberfläche und App nach Host (ADR 0021):
 * `/betreiber` und `/api/betreiber` gibt es nur auf dem Host von OPERATOR_URL,
 * und dort gibt es nichts anderes. Ohne OPERATOR_URL ist die Oberfläche aus.
 * Statische Dateien von Next (`/_next/…`) laufen nicht durch den Proxy.
 */
const operatorHost = process.env.OPERATOR_URL ? URL.parse(process.env.OPERATOR_URL)?.host : undefined;
// Gültigkeit (eigener Host, https) prüft serverEnv() beim Start (instrumentation).

export function isOperatorPath(pathname: string): boolean {
  return /^\/(api\/)?betreiber(\/|$)/.test(pathname);
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const onOperatorHost =
    operatorHost !== undefined && request.headers.get("host")?.toLowerCase() === operatorHost;
  if (isOperatorPath(pathname) === onOperatorHost) return NextResponse.next();
  if (onOperatorHost && pathname === "/") return NextResponse.redirect(new URL("/betreiber", request.url));
  return new NextResponse(null, { status: 404 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
