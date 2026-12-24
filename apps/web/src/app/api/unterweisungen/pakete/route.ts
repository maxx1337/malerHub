import * as z from "zod";
import { beginPackage } from "@/modules/training/content";
import { trainingAccess } from "@/modules/training/http";
import { db } from "@/server/db";

const input = z.object({ topicId: z.uuid(), byteSize: z.number().int().positive() });

/** Upload eines Lernpakets beginnen. Die Teile folgen unter `/[id]`. */
export async function POST(request: Request) {
  const ctx = await trainingAccess("training.manage");
  if (ctx instanceof Response) return ctx;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const result = await beginPackage(db(), ctx, parsed.data.topicId, parsed.data.byteSize);
  if (!result.ok) return Response.json({ message: result.message }, { status: 422 });
  return Response.json({ id: result.data.packageId }, { status: 201 });
}
