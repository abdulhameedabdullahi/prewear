"use client";

const MAX_INPUT = 4 * 1024 * 1024;
const MAX_SIDE = 1280;
const MAX_OUTPUT = 1024 * 1024;

export class PhotoError extends Error {}

/**
 * F7: reject non-JPEG/PNG and files over 4 MB, then resize on the phone to ≤ 1,280 px
 * and ≤ 1 MB JPEG. Re-encoding through a canvas also drops EXIF (including GPS).
 */
export async function preparePhoto(file: File): Promise<{ blob: Blob; brightness: number; width: number; height: number }> {
  if (!["image/jpeg", "image/png"].includes(file.type)) throw new PhotoError("Use a JPEG or PNG photo.");
  if (file.size > MAX_INPUT) throw new PhotoError("That photo is over 4 MB. Try another one.");

  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // Cheap brightness sample for instant "too dark" feedback before uploading.
  const sample = ctx.getImageData(0, 0, width, height).data;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < sample.length; i += 4 * 97) {
    sum += 0.299 * sample[i] + 0.587 * sample[i + 1] + 0.114 * sample[i + 2];
    n++;
  }

  let quality = 0.85;
  let blob = await toBlob(canvas, quality);
  while (blob.size > MAX_OUTPUT && quality > 0.4) {
    quality -= 0.15;
    blob = await toBlob(canvas, quality);
  }
  return { blob, brightness: sum / n, width, height };
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new PhotoError("Could not read that photo."))), "image/jpeg", quality),
  );
