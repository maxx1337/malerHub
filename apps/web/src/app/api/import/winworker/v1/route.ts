import { handleWinworkerImport } from "@/server/import-api";

export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return handleWinworkerImport(req);
}
