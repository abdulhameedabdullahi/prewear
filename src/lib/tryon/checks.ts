/**
 * Checks on every image that goes into or comes out of a try-on, so we never rely on the API
 * blindly. Pure functions over image bytes (sharp only, no app imports), so they run in unit
 * tests and in scripts/tryon-smoke.mjs as well as on the server.
 *
 * Each failed check gives a code and a plain-English message the shopper or designer can act on.
 * "block" stops the upload or try-on before any credit is spent; "warn" is advice only.
 */
import sharp, { type Metadata } from "sharp";
import {
  bodyBox,
  decide,
  FALLBACK_BODY_BOX,
  FIDELITY,
  kmeansLab,
  paletteDistance,
  rgbToLab,
  type Box,
  type Cluster,
  type Flag,
  type Lab,
  type Landmark,
} from "./fidelity.ts";

/** Every threshold in one place. Change them here; the tests read them from here too. */
export const THRESHOLDS = {
  /** Clothsy's upload limit. Our resize keeps photos far below it. */
  maxBytes: 4 * 1024 * 1024,
  /** Short side in px. Smaller and the try-on comes out soft. */
  minShortSide: 512,
  /**
   * Exposure is judged on the whole frame, never on its average: a person with dark skin in
   * dark clothes, in good light, has a low average brightness but bright parts elsewhere.
   * "Too dark" = even the brightest tenth of the photo (90th percentile luminance, 0–255) is
   * below this. Measured (2026-12-24): normal photos 240+; the same photos darkened to a third,
   * 86 (still usable); to a fifth, 49 (too dark to read).
   */
  minBrightP90: 60,
  /** "Washed out" = even the darkest tenth (10th percentile) is brighter than this. */
  maxDarkP10: 200,
  /**
   * Blur, relative to the photo's own contrast, so dim light, low contrast or skin tone can't
   * read as blur: the histogram is equalised first (contrast-limited, see equalise()), then the
   * variance of the Laplacian (edge strength) is divided by the variance of the pixels.
   * Measured on the three demo garments (2026-12-24): sharp 0.21–1.38; the same darkened to a
   * third 0.20–1.41 (barely moves; the old absolute score fell from 9,574 to 1,072); Gaussian
   * blur σ 2 px 0.04–0.32 (soft but usable); σ 4 px 0.008–0.027, also when dark. 0.03 refuses
   * σ 4 and worse.
   */
  minRelativeSharpness: 0.03,
  /**
   * How far equalisation may stretch any grey level. Full equalisation (no limit) turned JPEG
   * noise in a blurred photo's flat areas into fake edges: a σ 4 blur scored 0.23 against 0.48
   * sharp. With 2, sharp and blurred are 8× or more apart.
   */
  equaliseClip: 2,
  /** Garments: height / width at least this ("portrait-ish"; square passes). */
  garmentMinAspect: 0.9,
  /**
   * Garments: share of the frame that differs from the corner (background) colour. Below the
   * block level the garment is genuinely tiny: a dress spanning half the photo's width and height
   * covers about 17%. Between the two we add the design with a tip to crop closer: a whole dress
   * with its sleeves out covers only 35–45% (the demo buba and iro: 42%; a designer's clear
   * photo at 37% was wrongly refused when 40% blocked), and pale fabric on a pale ground reads low.
   */
  garmentBlockCoverage: 0.2,
  garmentWarnCoverage: 0.4,
  /** RGB distance from the background colour beyond which a pixel counts as garment. */
  garmentPixelDistance: 40,
  /** Background counts as plain when the four corners agree within this distance, each corner is this even inside. */
  plainCornerSpread: 30,
  plainCornerNoise: 18,
  /**
   * dHash: a pixel pair sets its bit only when the left pixel is brighter by more than this many
   * grey levels. Without it, flat backgrounds (two pixels at 241) flip bits on any re-encode: a
   * WebP copy of a plain-background garment landed 10–14 bits from the original. With 6, every
   * copy we tried lands within 9 and different garments stay 16+ apart (measured below).
   */
  dHashDeadZone: 6,
  /**
   * dHash Hamming distance (0–64) at or below which the shopper photo and the garment are the
   * same picture. Measured on the three demo garments (2026-12-23): JPEG re-encodes of the same
   * photo land 0–2 bits away (the browser sends shopper photos as JPEG); WebP or resized copies
   * 4–9; the three different garments 16–20 apart. 6 catches the same file re-uploaded.
   */
  sameImageDistance: 6,
  /**
   * dHash distance at or below which a result is "basically" the garment or the unchanged
   * shopper photo. Every copy measured above (WebP, resized, watermarked) is within 9; different
   * garments are 16+ apart; unrelated photos average about 32. Start value: tune with the smoke
   * test, especially against the person photo (a try-on keeps the person's pose and background).
   */
  resultSameDistance: 10,
  /**
   * dHash alone can't tell "the shopper photo unchanged" from "the same person, same pose and
   * wall, in new clothes": the first real try-ons (2026-12-23) were 6–8 from the person photo
   * and wrongly hidden. So a result is only "the same picture" when it is also nearly identical
   * in colour: mean absolute RGB difference (0–255) on 32×32 thumbnails below this. Measured:
   * real try-ons 12.5–17.5 from the person photo; resized, re-compressed and watermarked copies
   * of the person or a garment 2.9–3.5.
   */
  resultMinColourDifference: 7,
  /** Results: short side at least this, long side at most this, in px. */
  resultMinSide: 256,
  resultMaxSide: 8000,
  /** Results: greyscale standard deviation below this means a blank or single-colour image. */
  resultMinStdev: 5,
} as const;

export type CheckCode =
  | "UNSUPPORTED_FILE"
  | "FILE_TOO_LARGE"
  | "UNREADABLE"
  | "TOO_SMALL"
  | "LANDSCAPE"
  | "TOO_DARK"
  | "TOO_BRIGHT"
  | "BLURRY"
  | "EXIF_PRESENT"
  | "GARMENT_NOT_PORTRAIT"
  | "GARMENT_TOO_SMALL"
  | "GARMENT_LOOSE_CROP"
  | "GARMENT_BUSY_BACKGROUND"
  | "SAME_IMAGE";

export type CheckFailure = { code: CheckCode; message: string; severity: "block" | "warn" };
export type Metrics = Record<string, number | string | boolean | null>;
export type CheckResult = { ok: boolean; failures: CheckFailure[]; metrics: Metrics };

export type Subject = "person" | "garment";

const block = (code: CheckCode, message: string): CheckFailure => ({ code, message, severity: "block" });
const warn = (code: CheckCode, message: string): CheckFailure => ({ code, message, severity: "warn" });
const result = (failures: CheckFailure[], metrics: Metrics): CheckResult => ({
  ok: !failures.some((f) => f.severity === "block"),
  failures,
  metrics,
});

/** The first few bytes say what a file really is, whatever its name or declared type. */
export function sniffType(buf: Buffer): "image/jpeg" | "image/png" | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  return null;
}

/** Real JPEG or PNG, within the size limit, big enough, portrait or square. */
export async function checkFile(buf: Buffer, subject: Subject): Promise<CheckResult> {
  const type = sniffType(buf);
  const metrics: Metrics = { bytes: buf.length, type };
  const who = subject === "person" ? "photo" : "garment photo";
  if (!type) return result([block("UNSUPPORTED_FILE", `That ${who} isn’t a JPEG or PNG. Choose a JPEG or PNG image.`)], metrics);
  if (buf.length > THRESHOLDS.maxBytes)
    return result([block("FILE_TOO_LARGE", `That ${who} is over 4 MB. Choose a smaller one.`)], metrics);

  let width = 0;
  let height = 0;
  try {
    ({ width = 0, height = 0 } = await sharp(buf).metadata());
  } catch {
    return result([block("UNREADABLE", `We couldn’t open that ${who}. Try another one.`)], metrics);
  }
  Object.assign(metrics, { width, height });

  const failures: CheckFailure[] = [];
  if (Math.min(width, height) < THRESHOLDS.minShortSide) {
    failures.push(
      block(
        "TOO_SMALL",
        subject === "person"
          ? "The photo is too small. Use your camera at full quality."
          : `The garment photo is too small. Use one at least ${THRESHOLDS.minShortSide} px on its short side.`,
      ),
    );
  }
  if (width > height) {
    failures.push(
      block(
        "LANDSCAPE",
        subject === "person"
          ? "Hold your phone upright so your whole body fits in the frame."
          : "Use an upright (portrait) or square garment photo.",
      ),
    );
  }
  return result(failures, metrics);
}

/** Not too dark, not washed out, not blurry, and no EXIF (location) data left in the file. */
export async function checkShopperPhoto(buf: Buffer): Promise<CheckResult> {
  const [exp, sharpness, meta] = await Promise.all([exposure(buf), relativeSharpness(buf), sharp(buf).metadata()]);
  const hasExif = !!meta.exif?.length;
  const metrics: Metrics = { luminance: round(exp.mean), p10: exp.p10, p90: exp.p90, sharpness: round(sharpness, 3), exif: hasExif };
  const failures: CheckFailure[] = [];
  if (exp.p90 < THRESHOLDS.minBrightP90)
    failures.push(block("TOO_DARK", "The photo is too dark. Stand facing a window or a bright light."));
  if (exp.p10 > THRESHOLDS.maxDarkP10) failures.push(block("TOO_BRIGHT", "The photo is washed out. Move out of direct sunlight."));
  // Judge blur once the exposure is right: a photo that's mostly black has no edges to measure.
  if (!failures.length && sharpness < THRESHOLDS.minRelativeSharpness)
    failures.push(block("BLURRY", "The photo is blurry. Hold your phone still, or lean it on something, and try again."));
  // Our resize drops EXIF; this proves it, so a GPS position can never reach Clothsy.
  if (hasExif) failures.push(block("EXIF_PRESENT", "We couldn’t remove your photo’s hidden details. Please try again."));
  return result(failures, metrics);
}

/**
 * Designer uploads: portrait-ish, garment not tiny in the frame, and a nudge towards a plain
 * background. Coverage is measured against the corner colour, so it only means something on a
 * plain background: on a busy one we warn instead of measuring.
 */
export async function checkGarmentPhoto(buf: Buffer): Promise<CheckResult> {
  const { width = 0, height = 0 } = await sharp(buf).metadata();
  const aspect = width ? height / width : 0;
  const bg = await backgroundStats(buf);
  const metrics: Metrics = {
    aspect: round(aspect, 2),
    coverage: round(bg.coverage, 2),
    plainBackground: bg.plain,
    cornerSpread: round(bg.cornerSpread),
    cornerNoise: round(bg.cornerNoise),
  };
  const failures: CheckFailure[] = [];
  if (aspect < THRESHOLDS.garmentMinAspect)
    failures.push(block("GARMENT_NOT_PORTRAIT", "Use an upright garment photo: taller than it is wide, or square."));
  if (!bg.plain) {
    failures.push(
      warn(
        "GARMENT_BUSY_BACKGROUND",
        "Try-ons come out best when the garment is on a plain, light background. This one looks busy.",
      ),
    );
  } else if (bg.coverage < THRESHOLDS.garmentBlockCoverage) {
    failures.push(
      block(
        "GARMENT_TOO_SMALL",
        `The garment fills only ${Math.round(bg.coverage * 100)}% of the photo. Crop closer so it fills most of the frame.`,
      ),
    );
  } else if (bg.coverage < THRESHOLDS.garmentWarnCoverage) {
    failures.push(
      warn(
        "GARMENT_LOOSE_CROP",
        `The garment fills ${Math.round(bg.coverage * 100)}% of the photo. Try-ons come out best when it fills most of the frame, so crop closer if you can.`,
      ),
    );
  }
  return result(failures, metrics);
}

/** Refuse when the "shopper photo" is really the garment (or the same picture twice). */
export async function checkNotSameImage(person: Buffer, garment: Buffer): Promise<CheckResult> {
  const distance = hamming(await dHash(person), await dHash(garment));
  const failures =
    distance <= THRESHOLDS.sameImageDistance
      ? [block("SAME_IMAGE", "That’s the garment photo, not a photo of you. Add a photo of yourself.")]
      : [];
  return result(failures, { distanceToGarment: distance });
}

/** Everything checked just before a try-on starts, on the exact bytes the provider will get. */
export async function checkTryonInputs(person: Buffer, garment: Buffer): Promise<CheckResult> {
  const personFile = await checkFile(person, "person");
  const garmentFile = await checkFile(garment, "garment");
  const parts = [personFile, garmentFile];
  if (personFile.ok && garmentFile.ok) parts.push(await checkNotSameImage(person, garment));
  return result(
    parts.flatMap((p) => p.failures),
    {
      personBytes: personFile.metrics.bytes,
      personWidth: personFile.metrics.width ?? null,
      personHeight: personFile.metrics.height ?? null,
      garmentBytes: garmentFile.metrics.bytes,
      garmentWidth: garmentFile.metrics.width ?? null,
      garmentHeight: garmentFile.metrics.height ?? null,
      distanceToGarment: parts[2]?.metrics.distanceToGarment ?? null,
    },
  );
}

// ---------------------------------------------------------------- results

/** Every flag a result can get; lib/tryon/fidelity.ts decides which ones hide it. */
export type ResultReason = Flag;

export type ResultReport = {
  ok: boolean;
  reasons: ResultReason[];
  format: string | null;
  width: number | null;
  height: number | null;
  stdev: number | null;
  distanceToGarment: number | null;
  distanceToPerson: number | null;
  /** Mean RGB difference (0–255) to each reference; see THRESHOLDS.resultMinColourDifference. */
  colourDiffToGarment: number | null;
  colourDiffToPerson: number | null;
  /** Clothsy's machine-readable AI label (IPTC DigitalSourceType in the XMP). Missing = a soft flag. */
  aiLabel: { found: boolean; digitalSourceType: string | null };
  /** Garment colours against the colours in the result's body area (lib/tryon/fidelity.ts). */
  colour?: {
    meanDeltaE: number;
    perColour: number[];
    garment: Cluster[];
    result: Cluster[];
    /** Where the body area came from: the shopper photo's pose landmarks, or the fallback box. */
    box: "pose" | "fallback";
  } | null;
};

/**
 * Run on the provider's bytes as received, before anything is shown. A result that is blank,
 * or basically the garment or the unchanged shopper photo, is not a try-on.
 */
export async function verifyResult(
  raw: Buffer,
  refs: { garment?: Buffer; person?: Buffer; personPose?: Landmark[] | null },
): Promise<ResultReport> {
  const report: ResultReport = {
    ok: false,
    reasons: [],
    format: null,
    width: null,
    height: null,
    stdev: null,
    distanceToGarment: null,
    distanceToPerson: null,
    colourDiffToGarment: null,
    colourDiffToPerson: null,
    aiLabel: readAiLabel(raw, undefined),
  };

  let meta: Metadata;
  try {
    meta = await sharp(raw).metadata();
    const stats = await sharp(raw).flatten({ background: "#ffffff" }).greyscale().stats();
    report.stdev = round(stats.channels[0]?.stdev ?? 0);
  } catch {
    report.reasons.push("BLANK_RESULT"); // doesn't decode: there is nothing to show
    return report;
  }
  report.format = meta.format ?? null;
  report.width = meta.width ?? null;
  report.height = meta.height ?? null;
  report.aiLabel = readAiLabel(raw, meta.xmp);

  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (Math.min(w, h) < THRESHOLDS.resultMinSide || Math.max(w, h) > THRESHOLDS.resultMaxSide || (report.stdev ?? 0) < THRESHOLDS.resultMinStdev) {
    report.reasons.push("BLANK_RESULT");
  }

  // "The same picture" = same structure (dHash) AND same colours. Either alone misfires: a real
  // try-on keeps the person's pose and background, so its structure is close to the person photo.
  const hash = await dHash(raw);
  const same = async (ref: Buffer) => {
    const distance = hamming(hash, await dHash(ref));
    const colour = round(await colourDifference(raw, ref));
    return { distance, colour, same: distance <= THRESHOLDS.resultSameDistance && colour < THRESHOLDS.resultMinColourDifference };
  };
  if (refs.garment) {
    const g = await same(refs.garment);
    report.distanceToGarment = g.distance;
    report.colourDiffToGarment = g.colour;
    if (g.same) report.reasons.push("RESULT_EQUALS_GARMENT");
  }
  if (refs.person) {
    const p = await same(refs.person);
    report.distanceToPerson = p.distance;
    report.colourDiffToPerson = p.colour;
    if (p.same) report.reasons.push("RESULT_EQUALS_PERSON");
  }
  if (refs.garment) {
    // A try-on keeps the shopper's framing, so the shopper photo's landmarks locate the body in
    // the result too. The browser adds the result's own landmarks later (silhouette check).
    const box = bodyBox(refs.personPose);
    report.colour = await colourFidelity(raw, refs.garment, box ?? FALLBACK_BODY_BOX).then(
      (c) => (c ? { ...c, box: box ? ("pose" as const) : ("fallback" as const) } : null),
      () => null,
    );
    if (report.colour && report.colour.meanDeltaE > FIDELITY.maxColourDeltaE) report.reasons.push("COLOUR_MISMATCH");
  }
  if (!report.aiLabel.found) report.reasons.push("NO_AI_LABEL");
  report.ok = !decide(report.reasons).hide;
  return report;
}

/** Lab colours of an RGB buffer, every pixel or only those `keep` lets through. */
function labPixels(data: Buffer, keep?: (r: number, g: number, b: number) => boolean): Lab[] {
  const out: Lab[] = [];
  for (let i = 0; i + 2 < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (!keep || keep(r, g, b)) out.push(rgbToLab(r, g, b));
  }
  return out;
}

/** The garment's main colours, background left out (pixels close to the corner colour). */
export async function garmentPalette(buf: Buffer): Promise<Cluster[]> {
  const bg = await backgroundStats(buf);
  const data = await sharp(buf).flatten({ background: "#ffffff" }).removeAlpha().resize(64, 64, { fit: "inside" }).raw().toBuffer();
  const [br, bgG, bb] = bg.background;
  const garment = labPixels(data, (r, g, b) => Math.hypot(r - br, g - bgG, b - bb) > THRESHOLDS.garmentPixelDistance);
  // A busy background can't be told apart from the garment: use the whole photo then.
  return kmeansLab(garment.length >= 200 ? garment : labPixels(data));
}

/** The main colours inside a box (fractions of the frame) of an image. */
export async function regionPalette(buf: Buffer, box: Box): Promise<Cluster[]> {
  const { width = 0, height = 0 } = await sharp(buf).metadata();
  const left = Math.floor(box.left * width);
  const top = Math.floor(box.top * height);
  const w = Math.max(1, Math.min(width - left, Math.round(box.width * width)));
  const h = Math.max(1, Math.min(height - top, Math.round(box.height * height)));
  const data = await sharp(buf)
    .flatten({ background: "#ffffff" })
    .removeAlpha()
    .extract({ left, top, width: w, height: h })
    .resize(64, 64, { fit: "inside" })
    .raw()
    .toBuffer();
  return kmeansLab(labPixels(data), FIDELITY.resultClusters);
}

/** CIEDE2000 from the garment's colours to the result's body area. Null if either has no colours. */
export async function colourFidelity(result: Buffer, garment: Buffer, box: Box) {
  const [g, r] = await Promise.all([garmentPalette(garment), regionPalette(result, box)]);
  const d = paletteDistance(g, r);
  return d ? { ...d, garment: g, result: r } : null;
}

/**
 * Clothsy writes one XMP block whose IPTC DigitalSourceType ends in
 * "compositeWithTrainedAlgorithmicMedia" (docs: /docs/api/ai-label). Read sharp's copy of the
 * XMP, or scan the raw bytes if sharp couldn't parse the file.
 */
export function readAiLabel(raw: Buffer, xmp: Buffer | undefined): ResultReport["aiLabel"] {
  const text = (xmp ?? raw).toString("latin1");
  const m = text.match(/DigitalSourceType(?:="|>|\s*=\s*')\s*([^"'<\s]+)/);
  const value = m?.[1] ?? null;
  return { found: !!value && /trainedAlgorithmicMedia/i.test(value), digitalSourceType: value };
}

// ---------------------------------------------------------------- measurements

/**
 * Difference hash: shrink to 9×8 greyscale and record, for each row, whether each pixel is
 * clearly brighter than its right-hand neighbour (see THRESHOLDS.dHashDeadZone). 64 bits that
 * survive resizing and re-compression, so near-identical pictures land a few bits apart.
 */
export async function dHash(buf: Buffer): Promise<bigint> {
  const data = await sharp(buf).flatten({ background: "#ffffff" }).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let hash = BigInt(0);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const brighter = data[y * 9 + x] > data[y * 9 + x + 1] + THRESHOLDS.dHashDeadZone;
      hash = (hash << BigInt(1)) | (brighter ? BigInt(1) : BigInt(0));
    }
  }
  return hash;
}

/** Mean absolute RGB difference (0–255) between two images, compared as 32×32 thumbnails. */
export async function colourDifference(a: Buffer, b: Buffer) {
  const thumb = (buf: Buffer) =>
    sharp(buf).flatten({ background: "#ffffff" }).removeAlpha().resize(32, 32, { fit: "fill" }).raw().toBuffer();
  const [x, y] = await Promise.all([thumb(a), thumb(b)]);
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i]);
  return sum / x.length;
}

export function hamming(a: bigint, b: bigint) {
  let x = a ^ b;
  let n = 0;
  while (x) {
    n += Number(x & BigInt(1));
    x >>= BigInt(1);
  }
  return n;
}

/** Greyscale copy at most 512 px on its long side, as raw bytes. */
function greyscale512(buf: Buffer) {
  return sharp(buf)
    .flatten({ background: "#ffffff" })
    .greyscale()
    .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
}

/** Mean and 10th / 90th percentile luminance (0–255). */
export async function exposure(buf: Buffer) {
  const { data } = await greyscale512(buf);
  const hist = new Array<number>(256).fill(0);
  let sum = 0;
  for (const v of data) {
    hist[v]++;
    sum += v;
  }
  const at = (q: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= q * data.length) return v;
    return 255;
  };
  return { mean: sum / Math.max(1, data.length), p10: at(0.1), p90: at(0.9) };
}

/**
 * Contrast-limited histogram equalisation: spreads the grey levels a photo actually uses over
 * the full range (so a dim or low-contrast photo is judged like a bright one), but no level is
 * stretched more than `clip` times, so sensor and JPEG noise in flat areas isn't turned into
 * fake edges. Bins above clip × the mean bin count are cut and the excess shared out evenly.
 */
export function equalise(data: Uint8Array, clip: number): Uint8Array {
  const hist = new Array<number>(256).fill(0);
  for (const v of data) hist[v]++;
  const limit = (clip * data.length) / 256;
  let excess = 0;
  for (let v = 0; v < 256; v++) {
    if (hist[v] > limit) {
      excess += hist[v] - limit;
      hist[v] = limit;
    }
  }
  const lut = new Array<number>(256);
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v] + excess / 256;
    lut[v] = Math.round((acc / data.length) * 255);
  }
  return Uint8Array.from(data, (v) => lut[v]);
}

/**
 * Sharpness relative to the photo's own contrast: equalise (above), then divide the variance of
 * the 4-neighbour Laplacian (edge strength) by the variance of the pixels.
 */
export async function relativeSharpness(buf: Buffer) {
  const { data, info } = await greyscale512(buf);
  const eq = equalise(data, THRESHOLDS.equaliseClip);
  const { width: w, height: h } = info;
  let m = 0;
  let m2 = 0;
  for (const v of eq) {
    m += v;
    m2 += v * v;
  }
  const pixelVar = m2 / eq.length - (m / eq.length) ** 2;
  if (pixelVar <= 0) return 0;
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = eq[i - w] + eq[i + w] + eq[i - 1] + eq[i + 1] - 4 * eq[i];
      s += lap;
      s2 += lap * lap;
      n++;
    }
  }
  return n ? (s2 / n - (s / n) ** 2) / pixelVar : 0;
}

/** Corner colour as the background; how plain it is; share of the frame that isn't background. */
export async function backgroundStats(buf: Buffer) {
  const S = 64;
  const P = 6; // corner patch size
  const data = await sharp(buf).flatten({ background: "#ffffff" }).removeAlpha().resize(S, S, { fit: "fill" }).raw().toBuffer();
  const px = (x: number, y: number) => {
    const i = (y * S + x) * 3;
    return [data[i], data[i + 1], data[i + 2]] as const;
  };
  const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  const corners = [
    [0, 0],
    [S - P, 0],
    [0, S - P],
    [S - P, S - P],
  ].map(([cx, cy]) => {
    const pixels: (readonly [number, number, number])[] = [];
    for (let y = cy; y < cy + P; y++) for (let x = cx; x < cx + P; x++) pixels.push(px(x, y));
    const mean = [0, 1, 2].map((c) => pixels.reduce((s, p) => s + p[c], 0) / pixels.length);
    const noise = Math.sqrt(pixels.reduce((s, p) => s + dist(p, mean) ** 2, 0) / pixels.length);
    return { mean, noise };
  });
  const bg = [0, 1, 2].map((c) => corners.reduce((s, k) => s + k.mean[c], 0) / 4);
  const cornerSpread = Math.max(...corners.map((k) => dist(k.mean, bg)));
  const cornerNoise = Math.max(...corners.map((k) => k.noise));

  let garment = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (dist(px(x, y), bg) > THRESHOLDS.garmentPixelDistance) garment++;

  return {
    background: bg.map(Math.round),
    plain: cornerSpread <= THRESHOLDS.plainCornerSpread && cornerNoise <= THRESHOLDS.plainCornerNoise,
    cornerSpread,
    cornerNoise,
    coverage: garment / (S * S),
  };
}

const round = (n: number, dp = 1) => Math.round(n * 10 ** dp) / 10 ** dp;
