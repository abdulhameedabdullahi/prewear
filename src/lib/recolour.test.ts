import { test } from "node:test";
import assert from "node:assert/strict";
import { blurMask, hexToRgb, labToRgb, maskCoverage, recolour, rgbToLab, MIN_MASK_COVERAGE } from "./recolour.ts";

const W = 40;
const H = 60;

/** A shirt: a rectangle with sleeves, in `shirt`, on a plain `ground`, with shading folds. */
function scene(shirt: [number, number, number], ground: [number, number, number]) {
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const body = x >= 12 && x < 28 && y >= 15 && y < 45;
      const sleeves = y >= 15 && y < 25 && x >= 6 && x < 34;
      const on = body || sleeves;
      // Folds: every 5th column of the shirt is darker.
      const shade = on && x % 5 === 0 ? 0.7 : 1;
      const c = on ? shirt.map((v) => Math.round(v * shade)) : ground;
      px.set([c[0], c[1], c[2], 255], i * 4);
      mask[i] = on ? 1 : 0;
    }
  }
  return { px, mask };
}

const lab = (px: Uint8ClampedArray, i: number) => rgbToLab(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
const hueDeg = (a: number, b: number) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
const inside = 30 * W + 20; // a body pixel
const fold = 30 * W + 20 - 0; // x = 20 is a fold (20 % 5 === 0)
const flat = 30 * W + 21;
const outside = 5 * W + 5;

test("the shirt takes the new colour; the background doesn't change", () => {
  const { px, mask } = scene([200, 170, 40], [210, 210, 210]); // mustard shirt on grey
  const emerald = hexToRgb("#1f6b4f")!;
  const out = recolour(px, mask, emerald, 0);
  const [, ta, tb] = rgbToLab(emerald.r, emerald.g, emerald.b);
  const [, a, b] = lab(out, flat);
  assert.ok(Math.abs(hueDeg(a, b) - hueDeg(ta, tb)) < 8, `hue ${hueDeg(a, b)} vs ${hueDeg(ta, tb)}`);
  assert.deepEqual([...out.slice(outside * 4, outside * 4 + 4)], [210, 210, 210, 255]);
});

test("every shirt pixel keeps its lightness, so folds and shadows stay", () => {
  const { px, mask } = scene([200, 170, 40], [30, 30, 30]);
  const out = recolour(px, mask, hexToRgb("#3355cc")!);
  for (const i of [inside, fold, flat, 20 * W + 8 /* sleeve */]) {
    const before = lab(px, i)[0];
    const after = lab(out, i)[0];
    assert.ok(Math.abs(after - before) < 1.5, `L* ${before.toFixed(1)} → ${after.toFixed(1)}`);
  }
  // The fold is still darker than the flat part next to it.
  assert.ok(lab(out, fold)[0] < lab(out, flat)[0] - 5);
});

test("the input image is not changed", () => {
  const { px, mask } = scene([200, 170, 40], [210, 210, 210]);
  const copy = new Uint8ClampedArray(px);
  recolour(px, mask, hexToRgb("#aa2222")!);
  assert.deepEqual(px, copy);
});

test("a soft mask edge blends the old and new colour", () => {
  const { px, mask } = scene([200, 170, 40], [210, 210, 210]);
  mask[inside] = 0.5;
  const out = recolour(px, mask, hexToRgb("#1f6b4f")!, 0);
  const full = recolour(px, scene([200, 170, 40], [210, 210, 210]).mask, hexToRgb("#1f6b4f")!, 0);
  for (let c = 0; c < 3; c++) {
    const mid = (px[inside * 4 + c] + full[inside * 4 + c]) / 2;
    assert.ok(Math.abs(out[inside * 4 + c] - mid) <= 1);
  }
});

test("no clothing in the mask: nothing changes", () => {
  const { px } = scene([200, 170, 40], [210, 210, 210]);
  assert.deepEqual(recolour(px, new Float32Array(W * H), hexToRgb("#1f6b4f")!), px);
});

test("coverage: the share of the image that is clothing", () => {
  const { mask } = scene([0, 0, 0], [0, 0, 0]);
  const shirt = 16 * 30 + 2 * 6 * 10; // body + sleeve parts outside the body
  assert.equal(maskCoverage(mask), shirt / (W * H));
  const tiny = new Float32Array(100);
  tiny.fill(1, 0, 4);
  assert.ok(maskCoverage(tiny) < MIN_MASK_COVERAGE);
});

test("blurring softens the edge but keeps the middle", () => {
  const { mask } = scene([0, 0, 0], [0, 0, 0]);
  const soft = blurMask(mask, W, H, 2);
  assert.equal(soft[inside], 1);
  assert.equal(soft[outside], 0);
  const edge = 30 * W + 12; // first body column
  assert.ok(soft[edge] > 0 && soft[edge] < 1);
});

test("Lab round trip", () => {
  for (const [r, g, b] of [[0, 0, 0], [255, 255, 255], [200, 170, 40], [31, 107, 79], [128, 59, 67]]) {
    const [L, a, bb] = rgbToLab(r, g, b);
    const back = labToRgb(L, a, bb);
    back.forEach((v, i) => assert.ok(Math.abs(v - [r, g, b][i]) <= 1, `${[r, g, b]} → ${back}`));
  }
  assert.equal(hexToRgb("nope"), null);
  assert.deepEqual(hexToRgb("#1f6b4f"), { r: 31, g: 107, b: 79 });
});
