import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_LABEL, COLOUR_LABEL, SHARE_MAX_WIDTH, shareCardLayout, shareFileName, shareLabels, shortLink } from "./share-card.ts";

const base = { imageWidth: 768, imageHeight: 1152, designTitle: "Ankara wrap dress", brand: "Adaeze Studio", link: "prewear.app/c/demo" };

test("every card carries the AI-generated preview label", () => {
  for (const recolouredTo of [null, "Emerald"]) {
    const layout = shareCardLayout({ ...base, recolouredTo });
    assert.equal(layout.labels[0], AI_LABEL);
  }
});

test("a colour preview carries both labels, naming the colour", () => {
  const layout = shareCardLayout({ ...base, recolouredTo: "Emerald" });
  assert.deepEqual(layout.labels, [AI_LABEL, `${COLOUR_LABEL} · Emerald`]);
  assert.ok(layout.labels.every((l) => l.length > 0));
});

test("a colour preview never drops the AI label", () => {
  assert.deepEqual(shareLabels(null), [AI_LABEL]);
  assert.ok(shareLabels("Rust").includes(AI_LABEL));
});

test("the footer names the design, the brand and the campaign link", () => {
  const layout = shareCardLayout({ ...base, recolouredTo: null });
  assert.deepEqual(
    layout.texts.map((t) => t.text),
    ["Ankara wrap dress", "by Adaeze Studio", "prewear.app/c/demo"],
  );
});

test("the card keeps the image's shape, caps the width and adds the footer below", () => {
  const small = shareCardLayout({ ...base, recolouredTo: null });
  assert.equal(small.width, 768);
  assert.equal(small.image.height, 1152);
  assert.equal(small.footer.y, 1152);
  assert.equal(small.height, 1152 + small.footer.height);
  const big = shareCardLayout({ ...base, imageWidth: 2000, imageHeight: 3000, recolouredTo: null });
  assert.equal(big.width, SHARE_MAX_WIDTH);
  assert.equal(big.image.height, 1620);
});

test("the short link drops the scheme, www and trailing slash", () => {
  assert.equal(shortLink("https://www.prewear.app/", "demo"), "prewear.app/c/demo");
  assert.equal(shortLink("http://localhost:3000", "abc"), "localhost:3000/c/abc");
});

test("the file name is safe and readable", () => {
  assert.equal(shareFileName("Ìràwọ̀ wrap dress, puff sleeves"), "prewear-irawo-wrap-dress-puff-sleeves.jpg");
  assert.equal(shareFileName("!!!"), "prewear-look.jpg");
});
