import type { TenantContext } from "@malerhub/db";
import * as z from "zod";
import { attachPackage, pendingPackageSize, rejectPackage } from "@/modules/training/content";
import { PACKAGE_PART_BYTES, packageParts } from "@/modules/training/domain";
import { trainingAccess } from "@/modules/training/http";
import { packagePrefix, storePart, unpackInTurn } from "@/modules/training/packages";
import { PackageError } from "@/modules/training/scorm";
import { db } from "@/server/db";
import { triggerTrainingRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { fileStorage } from "@/server/storage";

type Params = { params: Promise<{ id: string }> };

/** Laufender Upload dieses Betriebs, sonst fertige Antwort. */
async function pending(params: Params["params"]) {
  const ctx = await trainingAccess("training.manage");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const byteSize = z.uuid().safeParse(id).success ? await pendingPackageSize(db(), ctx, id) : null;
  if (!byteSize) return new Response(null, { status: 404 });
  return { ctx, id, byteSize, prefix: packagePrefix(ctx.tenantId, id) };
}

/** Ein Teil der Datei (`?teil=0…`), genau so groß wie vereinbart. Wiederholen ist erlaubt. */
export async function PUT(request: Request, { params }: Params) {
  const upload = await pending(params);
  if (upload instanceof Response) return upload;
  const parts = packageParts(upload.byteSize);
  const part = z.coerce
    .number()
    .int()
    .min(0)
    .max(parts - 1)
    .safeParse(new URL(request.url).searchParams.get("teil") ?? undefined);
  if (!part.success) return new Response(null, { status: 400 });
  const expected =
    part.data === parts - 1 ? upload.byteSize - part.data * PACKAGE_PART_BYTES : PACKAGE_PART_BYTES;
  // Angegebene Länge zuerst prüfen, damit nichts Übergroßes gelesen wird.
  if (Number(request.headers.get("content-length")) !== expected) return new Response(null, { status: 400 });
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.byteLength !== expected) return new Response(null, { status: 400 });
  await storePart(fileStorage(), upload.prefix, part.data, data);
  return new Response(null, { status: 204 });
}

async function reject(ctx: TenantContext, id: string) {
  await rejectPackage(db(), ctx, id);
  await triggerTrainingRun();
}

/** Alle Teile sind da: prüfen, auspacken und dem Entwurf zuordnen. */
export async function POST(request: Request, { params }: Params) {
  const upload = await pending(params);
  if (upload instanceof Response) return upload;
  const { ctx, id, byteSize, prefix } = upload;
  const body = z.object({ topicId: z.uuid() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });
  try {
    const manifest = await unpackInTurn(fileStorage(), prefix, byteSize);
    const result = await attachPackage(db(), ctx, { topicId: body.data.topicId, packageId: id, ...manifest });
    if (!result.ok) {
      await reject(ctx, id);
      return Response.json({ message: result.message }, { status: 422 });
    }
    await triggerTrainingRun();
    publishAfterResponse(ctx.tenantId, "training");
    return Response.json({ revision: result.data.revision });
  } catch (error) {
    await reject(ctx, id);
    if (error instanceof PackageError) return Response.json({ message: error.message }, { status: 422 });
    throw error;
  }
}
