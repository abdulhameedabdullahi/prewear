import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateShopperPoses, resultHasPerson, type Landmark } from "./pose-rules.ts";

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
