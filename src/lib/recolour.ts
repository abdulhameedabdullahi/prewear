// "Change the colour on the spot": recolour the clothing in a finished try-on, on the phone, with
// no credits. Pure (works on RGBA arrays), so it is unit-tested; src/lib/client/segment.ts finds
// the clothing mask and draws the result.
//
// Each clothing pixel keeps its own lightness (CIE L*), so folds, shadows and texture stay; only
// its colour (a*, b*) moves to the chosen colourway. Outside the mask nothing changes, and the
// soft mask edge blends the two.

/** Below this share of the image covered by clothing, the colour preview is not offered. */
export const MIN_MASK_COVERAGE = 0.05;

/** Mask values under this count as "not clothing" (for coverage, and skipped when recolouring). */
export const MASK_FLOOR = 0.02;

/** A pixel counts towards coverage when its clothing confidence is at least this. */
export const MASK_ON = 0.5;

/** Box-blur radius for the mask edge, as a share of the image's long side (no hard outlines). */
export const MASK_BLUR_SHARE = 0.006;

/**
 * How much of each pixel's own colour difference from the garment's average is kept (0 = flat
 * colour, 1 = all of it). Some is kept so a print or a weave still reads under the new colour.
 */
export const VARIATION_KEEP = 0.35;

export type RGB = { r: number; g: number; b: number };

export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

// sRGB ↔ linear, by lookup: 256 entries one way, 4096 the other (fast enough for a phone).
const TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const LIN_STEPS = 4096;
const TO_SRGB = new Uint8ClampedArray(LIN_STEPS + 1);
for (let i = 0; i <= LIN_STEPS; i++) {
  const c = i / LIN_STEPS;
  TO_SRGB[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
}
const linToSrgb = (c: number) => TO_SRGB[Math.round(Math.min(1, Math.max(0, c)) * LIN_STEPS)];

// D65 white.
const XN = 0.95047;
const ZN = 1.08883;
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t * t * t > 216 / 24389 ? t * t * t : (116 * t - 16) / (24389 / 27));

/** sRGB (0–255) → CIE L*a*b*. */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const R = TO_LINEAR[r];
  const G = TO_LINEAR[g];
  const B = TO_LINEAR[b];
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN;
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN;
  const fy = f(y);
  return [116 * fy - 16, 500 * (f(x) - fy), 200 * (fy - f(z))];
}

/**
 * CIE L*a*b* → sRGB (0–255). A colour outside sRGB loses chroma (a*, b* shrink towards grey)
 * until it fits, so its lightness is kept rather than clipped channel by channel.
 */
export function labToRgb(L: number, a: number, b: number): [number, number, number] {
  for (let k = 1; ; k *= 0.85) {
    const fy = (L + 16) / 116;
    const x = XN * fInv(fy + (a * k) / 500);
    const y = fInv(fy);
    const z = ZN * fInv(fy - (b * k) / 200);
    const R = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
    const G = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
    const B = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
    const inGamut = R >= -0.001 && R <= 1.001 && G >= -0.001 && G <= 1.001 && B >= -0.001 && B <= 1.001;
    if (inGamut || k < 0.02) return [linToSrgb(R), linToSrgb(G), linToSrgb(B)];
  }
}

/** Share of the image that is clothing (mask ≥ MASK_ON). */
export function maskCoverage(mask: ArrayLike<number>) {
  let on = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] >= MASK_ON) on++;
  return mask.length ? on / mask.length : 0;
}

/** Separable box blur of a mask (values 0–1), radius in pixels: softens the edge. */
export function blurMask(mask: ArrayLike<number>, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(0, Math.round(radius));
  const out = Float32Array.from(mask);
  if (!r) return out;
  const tmp = new Float32Array(out.length);
  const pass = (src: Float32Array, dst: Float32Array, len: number, lines: number, step: number, lineStep: number) => {
    for (let line = 0; line < lines; line++) {
      const base = line * lineStep;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[base + Math.min(len - 1, Math.max(0, i)) * step];
      for (let i = 0; i < len; i++) {
        dst[base + i * step] = sum / (2 * r + 1);
        const out_ = Math.max(0, i - r);
        const in_ = Math.min(len - 1, i + r + 1);
        sum += src[base + in_ * step] - src[base + out_ * step];
      }
    }
  };
  pass(out, tmp, width, height, 1, width); // rows
  pass(tmp, out, height, width, width, 1); // columns
  return out;
}

/**
 * Recolour the clothing towards `target`, keeping every pixel's lightness. `pixels` is RGBA
 * (canvas ImageData order); `mask` holds one value 0–1 per pixel (1 = clothing). Returns a new
 * array; the input is not changed.
 */
export function recolour(pixels: Uint8ClampedArray, mask: ArrayLike<number>, target: RGB, keep = VARIATION_KEEP): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels);
  const n = mask.length;
  // The garment's average colour, weighted by the mask.
  let wSum = 0;
  let aSum = 0;
  let bSum = 0;
  const labs = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const m = mask[i];
    if (m < MASK_FLOOR) continue;
    const p = i * 4;
    const [L, a, b] = rgbToLab(pixels[p], pixels[p + 1], pixels[p + 2]);
    labs[i * 3] = L;
    labs[i * 3 + 1] = a;
    labs[i * 3 + 2] = b;
    wSum += m;
    aSum += a * m;
    bSum += b * m;
  }
  if (!wSum) return out;
  const meanA = aSum / wSum;
  const meanB = bSum / wSum;
  const [, ta, tb] = rgbToLab(target.r, target.g, target.b);

  for (let i = 0; i < n; i++) {
    const m = Math.min(1, mask[i]);
    if (m < MASK_FLOOR) continue;
    const p = i * 4;
    const L = labs[i * 3];
    const a = ta + (labs[i * 3 + 1] - meanA) * keep;
    const b = tb + (labs[i * 3 + 2] - meanB) * keep;
    const [r, g, bl] = labToRgb(L, a, b);
    out[p] = Math.round(pixels[p] * (1 - m) + r * m);
    out[p + 1] = Math.round(pixels[p + 1] * (1 - m) + g * m);
    out[p + 2] = Math.round(pixels[p + 2] * (1 - m) + bl * m);
  }
  return out;
}
