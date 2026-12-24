import "server-only";
import { HttpError } from "@/lib/http";
import { readUpload } from "@/lib/images";
import { BUCKETS } from "@/lib/supabase/admin";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isHex, type ColourDetail } from "@/lib/colourways";
import { paletteColour } from "@/lib/palette";

/** Long side of the stored fabric close-up: enough to see weave and print, small to load. */
export const FABRIC_MAX_SIDE = 1024;

/**
 * Store an optional fabric close-up for a design (or, in "colours", a real photo of one
 * colourway). Any orientation (a close-up is often landscape); EXIF dropped by the re-encode.
 * Returns the storage path, or null if no file.
 */
export async function storeFabric(
  supabase: SupabaseClient,
  userId: string,
  campaignId: string,
  upload: FormDataEntryValue | null,
  folder: "fabric" | "colours" = "fabric",
) {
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
  const path = `${userId}/${campaignId}/${folder}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(BUCKETS.garments).upload(path, img, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  return path;
}

/**
 * The colourways' details from the design form: a colour (hex) per name from "colourHex_<i>",
 * and an optional real photo from "colourPhoto_<i>" ("removeColourPhoto_<i>" takes one away),
 * <i> being the name's place in the colourways list. Returns the details and the storage paths
 * no longer used, for the caller to remove once the design is saved.
 */
export async function storeColourDetails(
  supabase: SupabaseClient,
  userId: string,
  campaignId: string,
  form: FormData,
  colourways: string[],
  previous: ColourDetail[],
) {
  const unused: string[] = [];
  const details: ColourDetail[] = [];
  for (const [i, name] of colourways.entries()) {
    const before = previous.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const hex = form.get(`colourHex_${i}`);
    const photo = await storeFabric(supabase, userId, campaignId, form.get(`colourPhoto_${i}`), "colours");
    let photoPath = before?.photo_path ?? null;
    if (photo || form.get(`removeColourPhoto_${i}`) === "1") {
      if (photoPath) unused.push(photoPath);
      photoPath = photo;
    }
    // A palette colour always paints with the palette's own shade (lib/palette.ts).
    const palette = paletteColour(name);
    details.push({ name, hex: palette ? palette.hex : isHex(hex) ? hex.toLowerCase() : (before?.hex ?? null), photo_path: photoPath });
  }
  // Colourways taken off the list: their photos go too.
  for (const p of previous) if (p.photo_path && !details.some((d) => d.photo_path === p.photo_path)) unused.push(p.photo_path);
  return { details, unused: [...new Set(unused)] };
}
