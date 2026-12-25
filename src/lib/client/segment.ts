"use client";

import { quietMediapipeInfo } from "@/lib/client/mediapipe-log";
import { MEDIAPIPE_VERSION } from "@/lib/client/pose";
import { AI_LABEL, COLOUR_LABEL } from "@/lib/share-card";
import { blurMask, hexToRgb, maskCoverage, MASK_BLUR_SHARE, MIN_MASK_COVERAGE, recolour } from "@/lib/recolour";

/**
 * The clothing mask for the colour preview: MediaPipe Tasks Vision ImageSegmenter with the
 * selfie_multiclass_256x256 model, in the browser, on the try-on RESULT (never the shopper's own
 * photo). Same pinned CDN build as the pose check. Masks and previews are cached per result.
 *
 * About 30 MB to download (a 13.8 MB WASM runtime and the 16.4 MB model), so nothing loads on
 * page load: preloadColourModel() starts it while the shopper waits for their first try-on
 * (skipped on Save-Data or 2G, where it loads on the first colour tap instead). The files are
 * kept with the Cache API, so a second design or a second visit doesn't download them again.
 */
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const BUNDLE_URL = `${CDN}/vision_bundle.mjs`;
const WASM_LOADER_URL = `${CDN}/wasm/vision_wasm_internal.js`;
const WASM_BINARY_URL = `${CDN}/wasm/vision_wasm_internal.wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite";
/** Cache API store for those files. Change it with any URL above; older stores are removed. */
const FILE_CACHE = `pw-colour-preview-${MEDIAPIPE_VERSION}-1`;
const FILE_CACHE_PREFIX = "pw-colour-preview-";
/** No preload on these connections (navigator.connection.effectiveType). */
const NO_PRELOAD_CONNECTIONS = ["slow-2g", "2g"];
/** The model works at 256 × 256; a 512 px copy is plenty and keeps it quick on a phone. */
const SEGMENT_MAX_SIDE = 512;
/** In the model's labels: background, hair, body-skin, face-skin, clothes, others. */
const CLOTHES_INDEX_FALLBACK = 4;

type MPMask = { width: number; height: number; getAsFloat32Array(): Float32Array; close(): void };
type Segmenter = { segment(image: HTMLCanvasElement): { confidenceMasks?: MPMask[]; close?(): void }; getLabels(): string[] };
type Vision = {
  ImageSegmenter: {
    createFromOptions(
      files: { wasmLoaderPath: string; wasmBinaryPath: string },
      options: {
        baseOptions: { modelAssetBuffer: Uint8Array; delegate: "CPU" | "GPU" };
        runningMode: "IMAGE";
        outputConfidenceMasks: boolean;
        outputCategoryMask: boolean;
      },
    ): Promise<Segmenter>;
  };
};

/** A file from the Cache API, fetched and stored on a miss. Straight from the network if the Cache API isn't there. */
async function cachedFile(url: string): Promise<Response> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(FILE_CACHE);
    const hit = await cache.match(url);
    if (hit) return hit;
  } catch {
    cache = null; // no Cache API (e.g. some private modes): plain fetch
  }
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  if (cache) await cache.put(url, res.clone()).catch(() => null); // full storage: still works, uncached
  return res;
}
const blobUrl = async (url: string, type: string) => URL.createObjectURL(new Blob([await (await cachedFile(url)).arrayBuffer()], { type }));

/** Removes stores left by an older version of these files. */
function pruneOldCaches() {
  caches
    ?.keys()
    .then((keys) => keys.filter((k) => k.startsWith(FILE_CACHE_PREFIX) && k !== FILE_CACHE).forEach((k) => caches.delete(k)))
    .catch(() => null);
}

export type ColourModelStatus = "idle" | "loading" | "ready" | "failed";
let status: ColourModelStatus = "idle";
const listeners = new Set<() => void>();
function setStatus(next: ColourModelStatus) {
  status = next;
  listeners.forEach((l) => l());
}
/** For useSyncExternalStore: whether the colour preview's model is loading, ready or failed. */
export const colourModel = {
  get: () => status,
  getServer: (): ColourModelStatus => "idle",
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

let loading: Promise<Segmenter> | null = null;
function load(): Promise<Segmenter> {
  if (!loading) {
    setStatus("loading");
    loading = (async () => {
      quietMediapipeInfo();
      pruneOldCaches();
      const [bundle, wasmLoaderPath, wasmBinaryPath, model] = await Promise.all([
        blobUrl(BUNDLE_URL, "text/javascript"),
        blobUrl(WASM_LOADER_URL, "text/javascript"),
        blobUrl(WASM_BINARY_URL, "application/wasm"),
        cachedFile(MODEL_URL).then(async (r) => new Uint8Array(await r.arrayBuffer())),
      ]);
      try {
        const vision = (await import(/* webpackIgnore: true */ bundle)) as Vision;
        return await vision.ImageSegmenter.createFromOptions(
          { wasmLoaderPath, wasmBinaryPath },
          {
            baseOptions: { modelAssetBuffer: model, delegate: "CPU" },
            runningMode: "IMAGE",
            outputConfidenceMasks: true,
            outputCategoryMask: false,
          },
        );
      } finally {
        [bundle, wasmLoaderPath, wasmBinaryPath].forEach((u) => URL.revokeObjectURL(u)); // read by now
      }
    })();
    loading.then(
      () => setStatus("ready"),
      () => setStatus("failed"), // the colour buttons then say it isn't available right now
    );
  }
  return loading;
}

/**
 * Start loading the colour preview while the shopper waits for their try-ons. Not on Save-Data
 * or a 2G connection: then it loads only if they tap a colour.
 */
export function preloadColourModel() {
  if (typeof window === "undefined" || loading) return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || NO_PRELOAD_CONNECTIONS.includes(connection?.effectiveType ?? "")) return;
  load().catch(() => null);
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
