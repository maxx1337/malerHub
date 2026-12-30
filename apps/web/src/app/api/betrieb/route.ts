import { can } from "@malerhub/auth";
import { IMAGE_MAX_BYTES } from "@/lib/brand";
import { type BrandingImages, brandingInput, saveBranding } from "@/server/branding";
import { BrandingImageError } from "@/server/branding-images";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { fileStorage } from "@/server/storage";

/** Zwei Bilder und die Textfelder. */
const MAX_BODY = 2 * IMAGE_MAX_BYTES + 64 * 1024;

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};

const bytes = async (file: File) => new Uint8Array(await file.arrayBuffer());

/**
 * Erscheinungsbild speichern (multipart). Route statt Server Action wegen der Bildgröße.
 * Antwort bei Bildfehlern: 422 mit `{ field, problem }`.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  // Nur Anfragen von der eigenen Seite.
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) {
    return new Response(null, { status: 403 });
  }
  if (!can(user.ctx, "branding.manage")) return new Response(null, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) {
    return new Response(null, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  if (!form) return new Response(null, { status: 400 });

  const reset = text(form, "reset") === "1";
  const input = brandingInput.safeParse({
    // Beim Zurücksetzen werden die Namen verworfen, dürfen also leer sein.
    displayName: reset ? "-" : text(form, "displayName"),
    shortName: reset ? "-" : text(form, "shortName"),
    iconBackground: text(form, "iconBackground"),
    accentColor: text(form, "accentColor"),
    address: text(form, "address"),
    phone: text(form, "phone"),
    email: text(form, "email"),
  });
  if (!input.success) {
    return Response.json({ field: String(input.error.issues[0]?.path[0] ?? "") }, { status: 422 });
  }

  const images: BrandingImages = {};
  const icon = form.get("icon");
  const logo = form.get("logo");
  const number = (key: string, fallback: number) => {
    const value = Number(text(form, key) || fallback);
    return Number.isFinite(value) ? value : fallback;
  };
  if (icon instanceof File) {
    images.icon = {
      data: await bytes(icon),
      crop: { zoom: number("zoom", 1), x: number("cropX", 0.5), y: number("cropY", 0.5) },
    };
  } else if (icon === "remove") images.icon = "remove";
  if (logo instanceof File) images.logo = await bytes(logo);
  else if (logo === "remove") images.logo = "remove";

  try {
    await saveBranding(db(), fileStorage(), user.ctx, input.data, images, { reset });
  } catch (error) {
    if (!(error instanceof BrandingImageError)) throw error;
    // Welches Bild: das Symbol wird zuerst verarbeitet.
    const field = images.icon && images.icon !== "remove" && !images.logo ? "icon" : "image";
    return Response.json({ field, problem: error.problem }, { status: 422 });
  }
  return Response.json({ saved: true });
}
