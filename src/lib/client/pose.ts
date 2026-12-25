"use client";

import { quietMediapipeInfo } from "@/lib/client/mediapipe-log";
import { evaluateShopperPoses, resultHasPerson, type Landmark, type PhotoSide, type PoseCode } from "@/lib/tryon/pose-rules";

/**
 * MediaPipe Tasks Vision pose landmarker, in the browser, loaded from jsDelivr at a pinned version.
 *
 * Kept light for low-end Android phones: nothing loads until the photo step opens; the "lite"
 * pose model (3.2 MB) on the CPU (the GPU path fails on many cheap phones); one detection per
 * photo on a copy at most 512 px on its long side. The WebAssembly runtime is the heavy part
 * (13.8 MB before compression), cached by the browser after the first visit.
 *
 * If anything fails to load, or is too slow, callers get "unavailable" and the server's checks
 * carry on alone: the shopper is never stuck because of this check.
 */
export const MEDIAPIPE_VERSION = "1.5.0";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const MAX_SIDE = 512;

type Detectable = HTMLCanvasElement | HTMLImageElement | ImageBitmap;
type Landmarker = { detect(image: Detectable): { landmarks: Landmark[][] } };
type Vision = {
  FilesetResolver: { forVisionTasks(basePath: string): Promise<unknown> };
  PoseLandmarker: {
    createFromOptions(
      files: unknown,
      options: { baseOptions: { modelAssetPath: string; delegate: "CPU" | "GPU" }; runningMode: "IMAGE"; numPoses: number },
    ): Promise<Landmarker>;
  };
};

let loading: Promise<Landmarker> | null = null;

function load(): Promise<Landmarker> {
  loading ??= (async () => {
    quietMediapipeInfo();
    // Left unbundled on purpose: fetched from the CDN at runtime, only when needed.
    const vision = (await import(/* webpackIgnore: true */ `${CDN}/vision_bundle.mjs`)) as Vision;
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    // Up to 2 poses, so "more than one person" can be detected.
    return vision.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
      runningMode: "IMAGE",
      numPoses: 2,
    });
  })();
  return loading;
}

/** Start downloading early (when the photo step opens). Reports whether it worked. */
export function preloadPose(): Promise<boolean> {
  return load().then(
    () => true,
    () => false,
  );
}

/** The landmarker, or null if it failed to load or isn't ready within `waitMs`. */
async function landmarker(waitMs: number): Promise<Landmarker | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), waitMs)));
  try {
    return await Promise.race([load(), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function shrink(source: ImageBitmap | HTMLImageElement): HTMLCanvasElement {
  const w = "naturalWidth" in source ? source.naturalWidth : source.width;
  const h = "naturalHeight" in source ? source.naturalHeight : source.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export type PhotoPoseResult =
  | { status: "ok"; landmarks: Landmark[] }
  | { status: "retake"; code: PoseCode; message: string }
  | { status: "unavailable" };

/** Before upload: exactly one person, shoulders and hips visible (from behind, for a back photo). */
export async function poseCheckPhoto(photo: Blob, waitMs = 12_000, side: PhotoSide = "front"): Promise<PhotoPoseResult> {
  const lm = await landmarker(waitMs);
  if (!lm) return { status: "unavailable" };
  try {
    const bitmap = await createImageBitmap(photo);
    const canvas = shrink(bitmap);
    bitmap.close();
    const poses = lm.detect(canvas).landmarks;
    const verdict = evaluateShopperPoses(poses, side);
    if (!verdict.ok) return { status: "retake", code: verdict.code, message: verdict.message };
    return { status: "ok", landmarks: compact(poses[0]) };
  } catch {
    return { status: "unavailable" };
  }
}

/** Landmarks rounded to 3 places: enough for proportions, a small payload. */
const compact = (lm: Landmark[]) =>
  lm.map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, visibility: Math.round((p.visibility ?? 0) * 100) / 100 }));

export type ResultPose = { personFound: boolean; landmarks: Landmark[] | null };

/**
 * Before a result is revealed: is there a person in it, and where is their body (for the
 * silhouette check)? null when the check couldn't run (model not loaded in time, or the image
 * couldn't be read), so the caller shows the result.
 */
export async function poseCheckResult(url: string, waitMs = 4_000): Promise<ResultPose | null> {
  const lm = await landmarker(waitMs);
  if (!lm) return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous"; // a cross-origin image must allow reading its pixels
    img.src = url;
    await img.decode();
    const poses = lm.detect(shrink(img)).landmarks;
    return { personFound: resultHasPerson(poses), landmarks: poses[0] ? compact(poses[0]) : null };
  } catch {
    return null;
  }
}
