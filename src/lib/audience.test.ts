import { test } from "node:test";
import assert from "node:assert/strict";
import { filterDesigns, isAudienceFilter, matchesFilter, needsAudienceFilter, tryonTitle, type Audience } from "./audience.ts";

const d = (id: string, audience: Audience) => ({ id, audience });
const campaign = [d("wrap", "women"), d("kaftan", "women"), d("agbada", "men"), d("senator", "men"), d("adire", "unisex")];
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

test("women's filter: women's and unisex designs only", () => {
  assert.deepEqual(ids(filterDesigns(campaign, "women")), ["wrap", "kaftan", "adire"]);
});

test("men's filter: men's and unisex designs only", () => {
  assert.deepEqual(ids(filterDesigns(campaign, "men")), ["agbada", "senator", "adire"]);
});

test("all: every design, in the designer's order", () => {
  assert.deepEqual(ids(filterDesigns(campaign, "all")), ids(campaign));
});

test("unisex matches every filter", () => {
  for (const f of ["women", "men", "all"] as const) assert.ok(matchesFilter("unisex", f));
  assert.equal(matchesFilter("men", "women"), false);
  assert.equal(matchesFilter("women", "men"), false);
});

test("the filter shows only when designs are for more than one audience", () => {
  assert.equal(needsAudienceFilter(campaign), true);
  assert.equal(needsAudienceFilter([d("a", "women"), d("b", "women")]), false);
  assert.equal(needsAudienceFilter([d("a", "unisex")]), false);
  assert.equal(needsAudienceFilter([d("a", "women"), d("b", "unisex")]), true);
});

test("only known filter values are accepted from storage", () => {
  assert.ok(isAudienceFilter("men"));
  assert.equal(isAudienceFilter("kids"), false);
  assert.equal(isAudienceFilter(null), false);
});

test("the try-on title leads with the audience and adds the sample colour", () => {
  assert.equal(tryonTitle("Senator suit", "men", "Forest green"), "Men's senator suit, forest green");
  assert.equal(tryonTitle("Ankara wrap dress, puff sleeves", "women", "Emerald"), "Women's Ankara wrap dress, puff sleeves, emerald");
  assert.equal(tryonTitle("Adire shirt and trousers set", "unisex", null), "Unisex Adire shirt and trousers set");
});

test("the try-on title doesn't repeat what the name already says", () => {
  assert.equal(tryonTitle("Men's kaftan", "men", "Navy"), "Men's kaftan, navy");
  assert.equal(tryonTitle("Emerald wrap dress", "women", "Emerald"), "Women's emerald wrap dress");
  assert.ok(tryonTitle("x".repeat(200), "women", "Gold").length <= 120);
});
