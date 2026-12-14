import { authForHost } from "@/server/auth";

export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
  const hostAuth = await authForHost(request.headers.get("host"));
  return hostAuth ? hostAuth.auth.handler(request) : new Response(null, { status: 404 });
}

export { handle as GET, handle as POST };
