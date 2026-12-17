/** Build dieses Servers; die App vergleicht ihn mit ihrem eigenen Stand (`useAppUpdate`). */
export function GET() {
  return Response.json(
    { build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
