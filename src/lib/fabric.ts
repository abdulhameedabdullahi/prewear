import "server-only";
import { HttpError } from "@/lib/http";
import { readUpload } from "@/lib/images";
import { BUCKETS } from "@/lib/supabase/admin";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Long side of the stored fabric close-up: enough to see weave and print, small to load. */
export const FABRIC_MAX_SIDE = 1024;

/**
 * Store an optional fabric close-up for a design. Any orientation (a close-up is often
 * landscape); EXIF dropped by the re-encode. Returns the storage path, or null if no file.
 */
export async function storeFabric(supabase: SupabaseClient, userId: string, campaignId: string, upload: FormDataEntryValue | null) {
  if (!(upload instanceof File) || upload.size === 0) return null;
  const raw = await readUpload(upload);
  const img = await sharp(raw)
    .rotate()
    .resize({ width: FABRIC_MAX_SIDE, height: FABRIC_MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer()
    .catch(() => {
      throw new HttpError(422, "We couldn’t open that fabric photo. Try another one.", "UNREADABLE");
    });
  const path = `${userId}/${campaignId}/fabric/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(BUCKETS.garments).upload(path, img, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  return path;
}
