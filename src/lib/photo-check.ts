import "server-only";
import sharp from "sharp";

export type PhotoCheck = { ok: boolean; problems: string[] };

/**
 * F8: a cheap check before spending a credit. Server-side we can test light and framing;
 * "one person, body visible" is checked in the browser (see components/photo-capture) and
 * by Clothsy itself (PERSON_PHOTO_REJECTED is refunded).
 */
export async function checkPhoto(jpeg: Buffer): Promise<PhotoCheck> {
  const problems: string[] = [];
  const img = sharp(jpeg);
  const { width = 0, height = 0 } = await img.metadata();
  const stats = await img.clone().greyscale().stats();
  const brightness = stats.channels[0]?.mean ?? 128;

  if (Math.min(width, height) < 400) problems.push("The photo is too small. Use your camera at full quality.");
  if (height < width) problems.push("Hold your phone upright so your whole body fits in the frame.");
  if (brightness < 45) problems.push("The photo is too dark. Stand facing a window or a bright light.");
  if (brightness > 235) problems.push("The photo is washed out. Move out of direct sunlight.");

  return { ok: problems.length === 0, problems };
}
