import "server-only";
import { HttpError } from "@/lib/http";
import { normaliseGarment, readUpload } from "@/lib/images";
import { BUCKETS } from "@/lib/supabase/admin";
import { checkFile, checkGarmentPhoto } from "@/lib/tryon/checks";
import type { designerFromRequest } from "@/lib/auth";

type Supabase = Awaited<ReturnType<typeof designerFromRequest>>["supabase"];

/**
 * Check and store a garment photo, front or back, with the designer's own session (storage RLS).
 * A blocking problem refuses it before it's stored; the others come back as warnings.
 */
export async function storeGarment(supabase: Supabase, userId: string, campaignId: string, upload: File | null) {
  const garment = await normaliseGarment(await readUpload(upload));
  const file = await checkFile(garment, "garment");
  const framing = file.ok ? await checkGarmentPhoto(garment) : null;
  const failures = [...file.failures, ...(framing?.failures ?? [])];
  const stop = failures.find((x) => x.severity === "block");
  if (stop) throw new HttpError(422, stop.message, stop.code);
  const path = `${userId}/${campaignId}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(BUCKETS.garments).upload(path, garment, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  return { path, warnings: failures.map((x) => x.message) };
}

/**
 * The optional "Back of the garment" photo: same checks and storage as the front. Its problems
 * are named as the back photo's, so the designer knows which photo to fix.
 */
export async function storeBackGarment(supabase: Supabase, userId: string, campaignId: string, upload: FormDataEntryValue | null) {
  if (!(upload instanceof File) || upload.size === 0) return null;
  try {
    const stored = await storeGarment(supabase, userId, campaignId, upload);
    return { path: stored.path, warnings: stored.warnings.map((w) => `Back photo: ${w}`) };
  } catch (e) {
    if (e instanceof HttpError) throw new HttpError(e.status, `Back photo: ${e.message}`, e.code);
    throw e;
  }
}
