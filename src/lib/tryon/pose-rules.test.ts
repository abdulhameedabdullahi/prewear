import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateShopperPoses, MIN_VISIBILITY_BACK, resultHasPerson, type Landmark } from "./pose-rules.ts";

/** A 33-point pose with every point in view, optionally overriding some. */
function pose(overrides: Record<number, Partial<Landmark>> = {}): Landmark[] {
  return Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: 0.2 + i * 0.02, visibility: 0.95, ...overrides[i] }));
}

describe("evaluateShopperPoses", () => {
  it("accepts one person with shoulders and hips in view", () => {
    assert.deepEqual(evaluateShopperPoses([pose()]), { ok: true, people: 1 });
  });

  it("asks for a retake when nobody is in the photo", () => {
    const v = evaluateShopperPoses([]);
    assert.equal(v.ok, false);
    assert.equal(!v.ok && v.code, "NO_PERSON");
  });

  it("asks for a retake when more than one person is in the photo", () => {
    const v = evaluateShopperPoses([pose(), pose()]);
    assert.equal(!v.ok && v.code, "MULTIPLE_PEOPLE");
    assert.equal(v.people, 2);
  });

  it("asks to step back when the hips are hidden or outside the frame", () => {
    assert.equal(evaluateShopperPoses([pose({ 23: { visibility: 0.2 } })]).ok, false);
    const v = evaluateShopperPoses([pose({ 24: { y: 1.08 } })]);
    assert.equal(!v.ok && v.code, "BODY_NOT_VISIBLE");
    assert.match(!v.ok ? v.message : "", /shoulders and hips/);
  });

  it("asks to step back when a shoulder is hidden", () => {
    assert.equal(evaluateShopperPoses([pose({ 11: { visibility: 0.1 } })]).ok, false);
  });
});

describe("resultHasPerson", () => {
  it("needs at least one pose", () => {
    assert.equal(resultHasPerson([]), false);
    assert.equal(resultHasPerson([pose()]), true);
  });
});

describe("evaluateShopperPoses for a back photo", () => {
  // Facing away: no face (nose, eyes, ears: points 0–10 barely visible), and MediaPipe scores
  // the shoulders and hips lower than it would from the front.
  const facingAway = (shoulderHip: number) => {
    const face = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i, { visibility: 0.05 }]));
    return pose({ ...face, 11: { visibility: shoulderHip }, 12: { visibility: shoulderHip }, 23: { visibility: shoulderHip }, 24: { visibility: shoulderHip } });
  };

  it("passes a person facing away: shoulders and hips visible, no face", () => {
    assert.deepEqual(evaluateShopperPoses([facingAway(0.4)], "back"), { ok: true, people: 1 });
  });

  it("the same photo would fail as a front photo (that cut-off is stricter)", () => {
    assert.equal(evaluateShopperPoses([facingAway(0.4)]).ok, false);
  });

  it("the back cut-off is inclusive, and below it asks to step back", () => {
    assert.equal(evaluateShopperPoses([facingAway(MIN_VISIBILITY_BACK)], "back").ok, true);
    const v = evaluateShopperPoses([facingAway(MIN_VISIBILITY_BACK - 0.01)], "back");
    assert.equal(!v.ok && v.code, "BODY_NOT_VISIBLE");
    assert.match(!v.ok ? v.message : "", /from behind/);
  });

  it("still needs exactly one person, and hips inside the frame", () => {
    assert.equal(!evaluateShopperPoses([], "back").ok && "NO_PERSON", "NO_PERSON");
    assert.equal(evaluateShopperPoses([facingAway(0.6), facingAway(0.6)], "back").ok, false);
    assert.equal(evaluateShopperPoses([pose({ 24: { y: 1.08 } })], "back").ok, false);
  });
});
