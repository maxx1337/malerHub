import { type NextRequest, NextResponse } from "next/server";
import { isOperatorHost } from "@/lib/operator-host";

/**
 * Trennt Betreiber-Oberfläche und App nach Host (ADR 0021):
 * `/betreiber` und `/api/betreiber` gibt es nur auf dem Host von OPERATOR_URL,
 * und dort gibt es nichts anderes. Ohne OPERATOR_URL ist die Oberfläche aus.
 * Statische Dateien von Next (`/_next/…`) laufen nicht durch den Proxy.
 */
function isOperatorPath(pathname: string): boolean {
  return /^\/(api\/)?betreiber(\/|$)/.test(pathname);
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const onOperatorHost = isOperatorHost(request.headers.get("host"));
  if (isOperatorPath(pathname) === onOperatorHost) return NextResponse.next();
  if (onOperatorHost && pathname === "/") return NextResponse.redirect(new URL("/betreiber", request.url));
  return new NextResponse(null, { status: 404 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
