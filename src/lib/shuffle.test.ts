import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededOrder } from "./shuffle.ts";

const items = Array.from({ length: 5 }, (_, i) => ({ id: `design-${i}` }));

describe("seededOrder", () => {
  it("keeps every design, and the original list untouched", () => {
    const out = seededOrder(items, "shopper-a");
    assert.deepEqual([...out].sort((a, b) => a.id.localeCompare(b.id)), items);
    assert.equal(items[0].id, "design-0");
  });
  it("is stable for one shopper", () => assert.deepEqual(seededOrder(items, "s1"), seededOrder(items, "s1")));
  it("puts different designs first for different shoppers", () => {
    const firsts = new Set(Array.from({ length: 50 }, (_, i) => seededOrder(items, `shopper-${i}`)[0].id));
    assert.ok(firsts.size >= 4, `only ${[...firsts]} came first`);
  });
  it("keeps the designer's order without a seed (server render)", () => assert.deepEqual(seededOrder(items, ""), items));
});
