import { operatorAuth } from "@/server/operator";

export const dynamic = "force-dynamic";

/** Anmeldung der Betreiber (ADR 0021). Ohne OPERATOR_URL abgeschaltet. */
function handle(request: Request) {
  const auth = operatorAuth();
  return auth ? auth.handler(request) : new Response(null, { status: 404 });
}

export { handle as GET, handle as POST };
