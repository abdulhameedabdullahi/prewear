import "server-only";
import sharp from "sharp";
import { HttpError } from "@/lib/http";

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Check the file signature, not the extension (PRD: Application security). */
export function sniffImage(buf: Buffer): "image/jpeg" | "image/png" | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  return null;
}

export async function readUpload(file: File | null) {
  if (!file) throw new HttpError(400, "Attach a photo", "NO_FILE");
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, "That photo is over 4 MB", "TOO_LARGE");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(buf)) throw new HttpError(415, "Use a JPEG or PNG photo", "UNSUPPORTED");
  return buf;
}

/**
 * Normalise a customer photo: apply EXIF rotation, then re-encode.
 * sharp drops all metadata (EXIF, GPS) unless asked to keep it.
 */
export async function normalisePhoto(buf: Buffer) {
  return sharp(buf).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

export async function normaliseGarment(buf: Buffer) {
  return sharp(buf).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}

/** Small WebP with an "AI-generated preview" mark (≤ 250 KB target). */
export async function toWatermarkedWebp(buf: Buffer) {
  const base = sharp(buf).resize({ width: 768, height: 1152, fit: "inside", withoutEnlargement: true });
  const { width = 768, height = 1152 } = await base.clone().toBuffer({ resolveWithObject: true }).then((r) => r.info);
  const label = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="12" y="${height - 48}" rx="8" width="236" height="34" fill="rgba(0,0,0,0.55)"/>
      <text x="26" y="${height - 25}" font-family="Arial, sans-serif" font-size="17" fill="#fff">Preview · AI-generated</text>
    </svg>`,
  );
  let quality = 72;
  let out = await base.clone().composite([{ input: label }]).webp({ quality }).toBuffer();
  while (out.length > 250_000 && quality > 40) {
    quality -= 12;
    out = await base.clone().composite([{ input: label }]).webp({ quality }).toBuffer();
  }
  return out;
}
