/**
 * Does the try-on look like the designer's garment on the shopper's body? Pure maths (no image
 * library, no app imports), so it runs in unit tests, in the browser, on the server and in
 * scripts/eval-fidelity.mjs alike.
 *
 * - Colour: the garment's main colours (k-means in CIE Lab, background left out) against the
 *   colours in the result's body area, compared with CIEDE2000.
 * - Silhouette: body proportions from pose landmarks, shopper photo against result.
 * - Decision: hide a result only when it's plainly not a try-on (blank, the garment, the
 *   unchanged photo), or when two separate checks find it suspect. One soft flag alone is
 *   recorded but shown: every check has false alarms, two together rarely do.
 */

/** Every threshold in one place, each with why. */
export const FIDELITY = {
  /** Colour clusters per image. 4: a print's ground, its two or three motif colours. Tune 3–5. */
  colourClusters: 4,
  /**
   * Colour clusters in the result's body area. More than the garment's: the area also holds
   * skin, hair and background, and with only 4 clusters those merge with the garment's colours
   * and pull them off. Measured (2026-12-24, scripts/eval-fidelity.mjs on made-up cases): the
   * garment pasted onto a figure scored ΔE 11.3 with 4, 6.6 with 8; the same with its hue turned
   * 180°, 30.7 and 27.1. Extra colours in the result never count against it (see
   * paletteDistance), so more is safe.
   */
  resultClusters: 8,
  /** k-means rounds. Converges in well under this on 64×64 samples. */
  kmeansIterations: 12,
  /** Garment clusters smaller than this share of garment pixels are specks and seams: ignored. */
  minClusterShare: 0.05,
  /**
   * Weighted mean CIEDE2000 from each garment colour to its nearest colour in the result's body
   * area, above which the colour is suspect. ΔE 2–3 is a just-noticeable difference; 10+ reads
   * as a different shade; 12 allows for the result's lighting and shadows. Tune with
   * scripts/eval-fidelity.mjs.
   */
  maxColourDeltaE: 12,
  /**
   * Relative change in any body proportion (shoulder width and hip width against torso length,
   * torso length against image height) above which the silhouette is suspect: the result has
   * reshaped the shopper.
   */
  maxSilhouetteDrift: 0.15,
  /** Landmark visibility below this doesn't count (MediaPipe's own scale, 0–1). */
  minLandmarkVisibility: 0.5,
  /** How many soft flags together hide a result. */
  softFlagsToHide: 2,
} as const;

// ---------------------------------------------------------------- colour

export type Lab = [number, number, number];

const srgbToLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** sRGB (0–255) to CIE Lab, D65 white. */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const [R, G, B] = [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
  const x = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  const y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
  const z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIEDE2000 colour difference (Sharma, Wu & Dalal 2005). */
export function deltaE2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (b: number, a: number) => (b === 0 && a === 0 ? 0 : ((Math.atan2(b, a) / rad) + 360) % 360);
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);

  const Lmp = (L1 + L2) / 2;
  const Cmp = (C1p + C2p) / 2;
  let hmp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hmp = (h1p + h2p) / 2;
    else hmp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hmp - 30) * rad) +
    0.24 * Math.cos(2 * hmp * rad) +
    0.32 * Math.cos((3 * hmp + 6) * rad) -
    0.2 * Math.cos((4 * hmp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hmp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lmp - 50) ** 2) / Math.sqrt(20 + (Lmp - 50) ** 2);
  const Sc = 1 + 0.045 * Cmp;
  const Sh = 1 + 0.015 * Cmp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

export type Cluster = { lab: Lab; share: number };

/**
 * k-means on Lab colours. Deterministic: seeded at evenly spaced points of the colours sorted by
 * lightness, so the same image always gives the same palette (and the same score).
 */
export function kmeansLab(points: Lab[], k: number = FIDELITY.colourClusters, iterations: number = FIDELITY.kmeansIterations): Cluster[] {
  if (!points.length) return [];
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const n = Math.min(k, points.length);
  let centres: Lab[] = Array.from({ length: n }, (_, i) => sorted[Math.floor(((i + 0.5) / n) * sorted.length)]);
  let assign = new Array<number>(points.length).fill(0);
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    assign = points.map((p, i) => {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < centres.length; c++) {
        const d = (p[0] - centres[c][0]) ** 2 + (p[1] - centres[c][1]) ** 2 + (p[2] - centres[c][2]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best !== assign[i]) moved = true;
      return best;
    });
    const sums = centres.map(() => [0, 0, 0, 0]);
    points.forEach((p, i) => {
      const s = sums[assign[i]];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    });
    centres = centres.map((c, i) => (sums[i][3] ? [sums[i][0] / sums[i][3], sums[i][1] / sums[i][3], sums[i][2] / sums[i][3]] : c));
    if (!moved && it > 0) break;
  }
  const counts = centres.map((_, i) => assign.filter((a) => a === i).length);
  return centres
    .map((lab, i) => ({ lab: lab.map((v) => Math.round(v * 10) / 10) as Lab, share: counts[i] / points.length }))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share);
}

/**
 * How far the garment's colours are from the result's: for each main garment colour, the
 * CIEDE2000 to the nearest result colour, weighted by how much of the garment it covers. Extra
 * colours in the result (skin, background, hair) don't count against it: only garment colours
 * that went missing do.
 */
export function paletteDistance(garment: Cluster[], result: Cluster[]) {
  const main = garment.filter((c) => c.share >= FIDELITY.minClusterShare);
  if (!main.length || !result.length) return null;
  const total = main.reduce((s, c) => s + c.share, 0);
  const perColour = main.map((g) => Math.min(...result.map((r) => deltaE2000(g.lab, r.lab))));
  const mean = main.reduce((s, g, i) => s + g.share * perColour[i], 0) / total;
  return { meanDeltaE: Math.round(mean * 10) / 10, perColour: perColour.map((d) => Math.round(d * 10) / 10) };
}

// ---------------------------------------------------------------- body

export type Landmark = { x: number; y: number; visibility?: number };
export type Box = { left: number; top: number; width: number; height: number };

/** MediaPipe Pose landmark indexes. */
const L = { lShoulder: 11, rShoulder: 12, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26 } as const;

/**
 * Where the garment should be in a full-body photo when we have no landmarks: the middle of the
 * frame, shoulders to above the knees. Generous on purpose: extra skin or background in the box
 * doesn't hurt the colour check (see paletteDistance).
 */
export const FALLBACK_BODY_BOX: Box = { left: 0.3, top: 0.2, width: 0.4, height: 0.45 };

const seen = (p: Landmark | undefined) => !!p && (p.visibility ?? 1) >= FIDELITY.minLandmarkVisibility;

/**
 * The garment area (fractions of the frame) from pose landmarks: shoulders to knees, or to 1.6
 * torso lengths below the shoulders if the knees aren't visible, between the outermost shoulder
 * and hip plus a little either side. Null if the shoulders or hips can't be seen.
 */
export function bodyBox(lm: Landmark[] | null | undefined): Box | null {
  if (!lm) return null;
  const pts = [lm[L.lShoulder], lm[L.rShoulder], lm[L.lHip], lm[L.rHip]];
  if (!pts.every(seen)) return null;
  const shoulderY = (pts[0].y + pts[1].y) / 2;
  const hipY = (pts[2].y + pts[3].y) / 2;
  const torso = hipY - shoulderY;
  if (torso <= 0) return null;
  const knees = [lm[L.lKnee], lm[L.rKnee]].filter(seen);
  const bottom = knees.length ? Math.max(...knees.map((k) => k.y)) : shoulderY + 1.6 * torso;
  const xs = pts.map((p) => p.x);
  const pad = 0.1 * torso;
  const left = Math.max(0, Math.min(...xs) - pad);
  const right = Math.min(1, Math.max(...xs) + pad);
  const top = Math.max(0, shoulderY - 0.1 * torso);
  const bot = Math.min(1, bottom);
  if (right <= left || bot <= top) return null;
  return { left, top, width: right - left, height: bot - top };
}

export type Silhouette = { shoulderToTorso: number; hipToTorso: number; torsoToHeight: number };

/** Body proportions that don't depend on image size. Null if shoulders or hips can't be seen. */
export function silhouetteOf(lm: Landmark[] | null | undefined): Silhouette | null {
  if (!lm) return null;
  const [ls, rs, lh, rh] = [lm[L.lShoulder], lm[L.rShoulder], lm[L.lHip], lm[L.rHip]];
  if (![ls, rs, lh, rh].every(seen)) return null;
  const mid = (a: Landmark, b: Landmark) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const torso = Math.hypot(mid(ls, rs).x - mid(lh, rh).x, mid(ls, rs).y - mid(lh, rh).y);
  if (torso <= 0) return null;
  return {
    shoulderToTorso: Math.hypot(ls.x - rs.x, ls.y - rs.y) / torso,
    hipToTorso: Math.hypot(lh.x - rh.x, lh.y - rh.y) / torso,
    torsoToHeight: torso,
  };
}

/** The largest relative change in any proportion, and each one. */
export function silhouetteDrift(before: Silhouette, after: Silhouette) {
  const rel = (a: number, b: number) => (a > 0 ? Math.abs(b - a) / a : 0);
  const parts = {
    shoulderToTorso: rel(before.shoulderToTorso, after.shoulderToTorso),
    hipToTorso: rel(before.hipToTorso, after.hipToTorso),
    torsoToHeight: rel(before.torsoToHeight, after.torsoToHeight),
  };
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return {
    drift: r(Math.max(parts.shoulderToTorso, parts.hipToTorso, parts.torsoToHeight)),
    parts: { shoulderToTorso: r(parts.shoulderToTorso), hipToTorso: r(parts.hipToTorso), torsoToHeight: r(parts.torsoToHeight) },
  };
}

// ---------------------------------------------------------------- decision

/** Plainly not a try-on: hidden on its own. */
export const HARD_FLAGS = ["BLANK_RESULT", "RESULT_EQUALS_GARMENT", "RESULT_EQUALS_PERSON"] as const;
/** Each one alone may be a false alarm: hidden only with another. */
export const SOFT_FLAGS = ["COLOUR_MISMATCH", "SILHOUETTE_DRIFT", "NO_PERSON_IN_RESULT", "NO_AI_LABEL"] as const;
export type HardFlag = (typeof HARD_FLAGS)[number];
export type SoftFlag = (typeof SOFT_FLAGS)[number];
export type Flag = HardFlag | SoftFlag;

export function decide(flags: Flag[]): { hide: boolean; hard: HardFlag[]; soft: SoftFlag[] } {
  const hard = flags.filter((f): f is HardFlag => (HARD_FLAGS as readonly string[]).includes(f));
  const soft = [...new Set(flags.filter((f): f is SoftFlag => (SOFT_FLAGS as readonly string[]).includes(f)))];
  return { hide: hard.length > 0 || soft.length >= FIDELITY.softFlagsToHide, hard, soft };
}
