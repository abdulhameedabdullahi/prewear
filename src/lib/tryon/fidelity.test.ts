import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bodyBox,
  decide,
  deltaE2000,
  FIDELITY,
  kmeansLab,
  paletteDistance,
  rgbToLab,
  silhouetteDrift,
  silhouetteOf,
  type Lab,
  type Landmark,
} from "./fidelity.ts";

describe("rgbToLab", () => {
  it("maps white, black and pure red to their known Lab values", () => {
    const near = (a: Lab, b: Lab, tol = 0.1) => a.every((v, i) => Math.abs(v - b[i]) < tol);
    assert.ok(near(rgbToLab(255, 255, 255), [100, 0, 0]));
    assert.ok(near(rgbToLab(0, 0, 0), [0, 0, 0]));
    assert.ok(near(rgbToLab(255, 0, 0), [53.24, 80.09, 67.2], 0.1), JSON.stringify(rgbToLab(255, 0, 0)));
  });
});

describe("deltaE2000", () => {
  // Test pairs from Sharma, Wu & Dalal (2005), the reference data for CIEDE2000.
  const pairs: [Lab, Lab, number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  ];
  for (const [a, b, want] of pairs) {
    it(`${JSON.stringify(a)} vs ${JSON.stringify(b)} = ${want}`, () => {
      assert.ok(Math.abs(deltaE2000(a, b) - want) < 1e-3, `got ${deltaE2000(a, b)}`);
      assert.ok(Math.abs(deltaE2000(b, a) - want) < 1e-3, "symmetric");
    });
  }
  it("is zero for the same colour", () => assert.equal(deltaE2000([40, 10, -5], [40, 10, -5]), 0));
});

describe("kmeansLab", () => {
  const red = rgbToLab(181, 69, 43);
  const gold = rgbToLab(232, 176, 74);
  it("finds the two colours of a two-colour garment, with their shares", () => {
    const pts = [...Array(300).fill(red), ...Array(100).fill(gold)];
    const c = kmeansLab(pts, 2);
    assert.equal(c.length, 2);
    assert.ok(deltaE2000(c[0].lab, red) < 0.5 && Math.abs(c[0].share - 0.75) < 1e-9);
    assert.ok(deltaE2000(c[1].lab, gold) < 0.5 && Math.abs(c[1].share - 0.25) < 1e-9);
  });
  it("is deterministic: the same pixels always give the same palette", () => {
    const pts = Array.from({ length: 500 }, (_, i) => rgbToLab((i * 37) % 256, (i * 91) % 256, (i * 53) % 256));
    assert.deepEqual(kmeansLab(pts), kmeansLab(pts));
  });
  it("copes with fewer pixels than clusters, and with none", () => {
    assert.equal(kmeansLab([red], 4).length, 1);
    assert.deepEqual(kmeansLab([], 4), []);
  });
});

describe("paletteDistance", () => {
  const red = { lab: rgbToLab(181, 69, 43), share: 0.8 };
  const gold = { lab: rgbToLab(232, 176, 74), share: 0.2 };
  const skin = { lab: rgbToLab(122, 74, 42), share: 0.3 };
  const wall = { lab: rgbToLab(200, 200, 196), share: 0.4 };
  it("is near zero when the result contains the garment's colours, whatever else it holds", () => {
    const d = paletteDistance([red, gold], [skin, wall, { ...red, share: 0.2 }, { ...gold, share: 0.1 }])!;
    assert.ok(d.meanDeltaE < 1, JSON.stringify(d));
  });
  it("is large when a garment colour is missing from the result", () => {
    const blue = { lab: rgbToLab(33, 64, 168), share: 0.5 };
    const d = paletteDistance([red, gold], [skin, wall, blue])!;
    assert.ok(d.meanDeltaE > FIDELITY.maxColourDeltaE, JSON.stringify(d));
  });
  it("weights by share and ignores specks under the minimum share", () => {
    const speck = { lab: rgbToLab(0, 200, 0), share: FIDELITY.minClusterShare / 2 };
    const d = paletteDistance([red, speck], [red])!;
    assert.equal(d.meanDeltaE, 0);
    assert.deepEqual(d.perColour, [0]);
  });
  it("is null without colours to compare", () => {
    assert.equal(paletteDistance([], [red]), null);
    assert.equal(paletteDistance([red], []), null);
  });
});

/** A standing figure: shoulders at y 0.25, hips at 0.55, knees at 0.75. */
function pose({ shoulder = 0.2, hip = 0.14, torso = 0.3, cx = 0.5, vis = 1 } = {}): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  const top = 0.25;
  lm[11] = { x: cx + shoulder / 2, y: top, visibility: vis };
  lm[12] = { x: cx - shoulder / 2, y: top, visibility: vis };
  lm[23] = { x: cx + hip / 2, y: top + torso, visibility: vis };
  lm[24] = { x: cx - hip / 2, y: top + torso, visibility: vis };
  lm[25] = { x: cx + hip / 2, y: top + torso + 0.2, visibility: vis };
  lm[26] = { x: cx - hip / 2, y: top + torso + 0.2, visibility: vis };
  return lm;
}

describe("bodyBox", () => {
  it("spans shoulders to knees, a little wider than the body", () => {
    const b = bodyBox(pose())!;
    assert.ok(b.top < 0.25 && b.top > 0.2, `top ${b.top}`);
    assert.ok(Math.abs(b.top + b.height - 0.75) < 1e-9, "bottom at the knees");
    assert.ok(b.left < 0.4 && b.left + b.width > 0.6);
  });
  it("is null when the shoulders or hips can't be seen", () => {
    assert.equal(bodyBox(pose({ vis: 0.2 })), null);
    assert.equal(bodyBox(null), null);
  });
});

describe("silhouette", () => {
  it("doesn't drift when the body is the same, at any scale or position", () => {
    const a = silhouetteOf(pose())!;
    const b = silhouetteOf(pose({ cx: 0.45 }))!;
    assert.equal(silhouetteDrift(a, b).drift, 0);
  });
  it("measures the largest change across shoulders, hips and torso", () => {
    const before = silhouetteOf(pose())!;
    const wider = silhouetteOf(pose({ shoulder: 0.2 * 1.2 }))!;
    const d = silhouetteDrift(before, wider);
    assert.ok(Math.abs(d.parts.shoulderToTorso - 0.2) < 1e-3, JSON.stringify(d));
    assert.equal(d.drift, d.parts.shoulderToTorso);
    assert.ok(d.drift > FIDELITY.maxSilhouetteDrift);
  });
  it("stays under the limit for small differences (a looser garment, a slight turn)", () => {
    const d = silhouetteDrift(silhouetteOf(pose())!, silhouetteOf(pose({ hip: 0.14 * 1.1 }))!);
    assert.ok(d.drift < FIDELITY.maxSilhouetteDrift, JSON.stringify(d));
  });
  it("is null without visible shoulders and hips", () => assert.equal(silhouetteOf(pose({ vis: 0 })), null));
});

describe("decide", () => {
  it("shows a result with no flags, or with one soft flag", () => {
    assert.equal(decide([]).hide, false);
    for (const f of ["COLOUR_MISMATCH", "SILHOUETTE_DRIFT", "NO_PERSON_IN_RESULT", "NO_AI_LABEL"] as const) {
      assert.equal(decide([f]).hide, false, f);
    }
  });
  it("hides with two different soft flags, not the same one twice", () => {
    assert.equal(decide(["COLOUR_MISMATCH", "SILHOUETTE_DRIFT"]).hide, true);
    assert.equal(decide(["COLOUR_MISMATCH", "COLOUR_MISMATCH"]).hide, false);
  });
  it("always hides when the result is plainly not a try-on", () => {
    for (const f of ["BLANK_RESULT", "RESULT_EQUALS_GARMENT", "RESULT_EQUALS_PERSON"] as const) assert.equal(decide([f]).hide, true, f);
  });
});
