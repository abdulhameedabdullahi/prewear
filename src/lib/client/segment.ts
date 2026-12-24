"use client";

import { MEDIAPIPE_VERSION } from "@/lib/client/pose";
import { AI_LABEL, COLOUR_LABEL } from "@/lib/share-card";
import { blurMask, hexToRgb, maskCoverage, MASK_BLUR_SHARE, MIN_MASK_COVERAGE, recolour } from "@/lib/recolour";

/**
 * The clothing mask for the colour preview: MediaPipe Tasks Vision ImageSegmenter with the
 * selfie_multiclass_256x256 model, in the browser, on the try-on RESULT (never the shopper's own
 * photo). Same pinned CDN build as the pose check. The model is 16 MB, so nothing loads until the
 * shopper first taps a colour. Masks and previews are cached per result.
 */
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite";
/** The model works at 256 × 256; a 512 px copy is plenty and keeps it quick on a phone. */
const SEGMENT_MAX_SIDE = 512;
/** In the model's labels: background, hair, body-skin, face-skin, clothes, others. */
const CLOTHES_INDEX_FALLBACK = 4;

type MPMask = { width: number; height: number; getAsFloat32Array(): Float32Array; close(): void };
type Segmenter = { segment(image: HTMLCanvasElement): { confidenceMasks?: MPMask[]; close?(): void }; getLabels(): string[] };
type Vision = {
  FilesetResolver: { forVisionTasks(basePath: string): Promise<unknown> };
  ImageSegmenter: {
    createFromOptions(
      files: unknown,
      options: {
        baseOptions: { modelAssetPath: string; delegate: "CPU" | "GPU" };
        runningMode: "IMAGE";
        outputConfidenceMasks: boolean;
        outputCategoryMask: boolean;
      },
    ): Promise<Segmenter>;
  };
};

let loading: Promise<Segmenter> | null = null;
function load(): Promise<Segmenter> {
  loading ??= (async () => {
    const vision = (await import(/* webpackIgnore: true */ `${CDN}/vision_bundle.mjs`)) as Vision;
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    return vision.ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
      runningMode: "IMAGE",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
  })();
  loading.catch(() => (loading = null)); // a failed download can be retried later
  return loading;
}

export type ClothingMask = { image: HTMLImageElement; width: number; height: number; mask: Float32Array; coverage: number };

/** Bilinear upscale of a w×h mask to W×H. */
function upscale(src: Float32Array, w: number, h: number, W: number, H: number) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      const top = src[y0 * w + x0] * (1 - fx) + src[y0 * w + x1] * fx;
      const bottom = src[y1 * w + x0] * (1 - fx) + src[y1 * w + x1] * fx;
      out[y * W + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

const masks = new Map<string, Promise<ClothingMask | null>>();

/**
 * The soft clothing mask of a result image, at its full size, or null if the model couldn't load,
 * the image couldn't be read, or it found less than MIN_MASK_COVERAGE of clothing.
 */
export function clothingMask(resultUrl: string): Promise<ClothingMask | null> {
  let job = masks.get(resultUrl);
  if (!job) {
    job = (async () => {
      try {
        const [segmenter, image] = await Promise.all([
          load(),
          (async () => {
            const img = new Image();
            img.crossOrigin = "anonymous"; // a cross-origin image must allow reading its pixels
            img.src = resultUrl;
            await img.decode();
            return img;
          })(),
        ]);
        const W = image.naturalWidth;
        const H = image.naturalHeight;
        const scale = Math.min(1, SEGMENT_MAX_SIDE / Math.max(W, H));
        const small = document.createElement("canvas");
        small.width = Math.round(W * scale);
        small.height = Math.round(H * scale);
        small.getContext("2d")!.drawImage(image, 0, 0, small.width, small.height);

        const result = segmenter.segment(small);
        const labels = segmenter.getLabels().map((l) => l.toLowerCase());
        const index = labels.indexOf("clothes") >= 0 ? labels.indexOf("clothes") : CLOTHES_INDEX_FALLBACK;
        const m = result.confidenceMasks?.[index];
        if (!m) return null;
        const raw = Float32Array.from(m.getAsFloat32Array()); // copy before the masks are freed
        const mw = m.width;
        const mh = m.height;
        result.confidenceMasks?.forEach((x) => x.close());
        result.close?.();

        const coverage = maskCoverage(raw);
        if (coverage < MIN_MASK_COVERAGE) return { image, width: W, height: H, mask: new Float32Array(0), coverage };
        const mask = blurMask(upscale(raw, mw, mh, W, H), W, H, MASK_BLUR_SHARE * Math.max(W, H));
        return { image, width: W, height: H, mask, coverage };
      } catch {
        masks.delete(resultUrl);
        return null;
      }
    })();
    masks.set(resultUrl, job);
  }
  return job;
}

/**
 * Both labels drawn into the preview's own pixels (top left), so the image still carries them if
 * it is saved some other way, e.g. a long press.
 */
function burnLabels(ctx: CanvasRenderingContext2D, width: number) {
  const sans = getComputedStyle(document.documentElement).getPropertyValue("--font-dm-sans").trim();
  const px = Math.max(11, Math.round(width * 0.026));
  ctx.font = `500 ${px}px ${sans ? `${sans}, ` : ""}system-ui, sans-serif`;
  const pad = Math.round(px * 0.7);
  let y = Math.round(width * 0.03);
  for (const label of [AI_LABEL, COLOUR_LABEL]) {
    const w = ctx.measureText(label).width + 2 * pad;
    const h = Math.round(px * 1.9);
    ctx.fillStyle = "rgba(37, 33, 31, 0.88)"; // ink
    ctx.beginPath();
    ctx.roundRect(Math.round(width * 0.03), y, w, h, Math.round(px * 0.4));
    ctx.fill();
    ctx.fillStyle = "#f5f0e8"; // paper
    ctx.fillText(label, Math.round(width * 0.03) + pad, y + h / 2 + px * 0.36);
    y += h + Math.round(px * 0.5);
  }
}

const previews = new Map<string, Promise<string>>();

/** The result recoloured to `hex` inside the mask, as an object URL (cached per result and colour). */
export function colourPreviewUrl(resultUrl: string, m: ClothingMask, hex: string): Promise<string> {
  const key = `${resultUrl}|${hex}`;
  let job = previews.get(key);
  if (!job) {
    job = new Promise<string>((resolve, reject) => {
      const target = hexToRgb(hex);
      if (!target) return reject(new Error("bad colour"));
      const canvas = document.createElement("canvas");
      canvas.width = m.width;
      canvas.height = m.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(m.image, 0, 0);
      const data = ctx.getImageData(0, 0, m.width, m.height);
      data.data.set(recolour(data.data, m.mask, target));
      ctx.putImageData(data, 0, 0);
      burnLabels(ctx, m.width);
      canvas.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error("toBlob failed"))), "image/jpeg", 0.92);
    });
    job.catch(() => previews.delete(key));
    previews.set(key, job);
  }
  return job;
}
