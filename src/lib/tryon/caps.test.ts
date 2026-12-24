import { describe, it } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  capRefusal,
  shopperSpend,
  type SpendRow,
  CAP_MESSAGES,
  hexDistance,
  informativeHash,
  PER_SHOPPER_PER_CAMPAIGN,
  PER_SHOPPER_PER_DESIGN,
  PHOTO_CACHE_MAX_DISTANCE,
} from "./caps.ts";
import { dHash } from "./checks.ts";

const hex = async (buf: Buffer) => (await dHash(buf)).toString(16).padStart(16, "0");

describe("caps", () => {
  it("the shopper's messages state the real limits", () => {
    assert.match(CAP_MESSAGES.SHOPPER_DESIGN_CAP, new RegExp(`${PER_SHOPPER_PER_DESIGN} times`));
    assert.match(CAP_MESSAGES.SHOPPER_CAP, new RegExp(`all ${PER_SHOPPER_PER_CAMPAIGN} of your try-ons`));
  });

  it("hexDistance counts differing bits", () => {
    assert.equal(hexDistance("0000000000000000", "0000000000000000"), 0);
    assert.equal(hexDistance("0000000000000000", "000000000000000f"), 4);
    assert.equal(hexDistance("ffffffffffffffff", "0000000000000000"), 64);
  });

  it("a re-saved copy of a photo is a near-duplicate; a different photo isn't", async () => {
    const svg = (fill: string, x: number) =>
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#d8d2c8"/>
        <circle cx="${x}" cy="150" r="60" fill="#5a3a24"/><rect x="${x - 110}" y="230" width="220" height="460" fill="${fill}"/></svg>`);
    const photo = await sharp(svg("#3d5c3a", 300)).jpeg({ quality: 90 }).toBuffer();
    const resaved = await sharp(photo).resize(540).jpeg({ quality: 70 }).toBuffer();
    const moved = await sharp(svg("#3d5c3a", 180)).jpeg({ quality: 90 }).toBuffer();
    assert.ok(hexDistance(await hex(photo), await hex(resaved)) <= PHOTO_CACHE_MAX_DISTANCE);
    assert.ok(hexDistance(await hex(photo), await hex(moved)) > PHOTO_CACHE_MAX_DISTANCE);
    assert.ok(informativeHash(await hex(photo)));
  });

  it("a photo without large-scale structure never matches: its hash is nearly blank", async () => {
    const fine = (cell: number) =>
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900">
        <defs><pattern id="p" width="${cell * 2}" height="${cell * 2}" patternUnits="userSpaceOnUse">
        <rect width="${cell}" height="${cell}" fill="#222"/><rect x="${cell}" y="${cell}" width="${cell}" height="${cell}" fill="#222"/></pattern></defs>
        <rect width="600" height="900" fill="#ddd"/><rect width="600" height="900" fill="url(#p)"/></svg>`);
    const [a, b] = [await hex(await sharp(fine(12)).jpeg().toBuffer()), await hex(await sharp(fine(20)).jpeg().toBuffer())];
    assert.ok(hexDistance(a, b) <= PHOTO_CACHE_MAX_DISTANCE, "two different fine patterns hash alike");
    assert.equal(informativeHash(a), false);
  });
});

describe("back views count towards the caps like any try-on", () => {
  // Rows as the mock provider leaves them: a mock try-on is never charged, so a finished one
  // only counts while in flight. Real (Clothsy) rows carry "tryon.success" once charged.
  const front = (design: string, status = "done", charged = ["tryon.success"]): SpendRow => ({ design_id: design, side: "front", status, charged });
  const back = (design: string, status = "done", charged = ["tryon.success"]): SpendRow => ({ design_id: design, side: "back", status, charged });
  const refusal = (rows: SpendRow[], designId: string) =>
    capRefusal({
      perDesign: shopperSpend(rows, designId),
      perShopper: shopperSpend(rows),
      perIp: 0,
      perCampaign: 0,
      campaignCap: 100,
      creditsStopped: false,
    });

  it("a back view is one try-on, on its design and across the campaign", () => {
    const rows = [front("a"), back("a")];
    assert.equal(shopperSpend(rows, "a"), 2);
    assert.equal(shopperSpend(rows), 2);
  });

  it("front and back of one design use up that design's cap", () => {
    assert.equal(PER_SHOPPER_PER_DESIGN, 2);
    assert.equal(refusal([front("a")], "a"), null); // the back view may start
    assert.equal(refusal([front("a"), back("a")], "a"), "SHOPPER_DESIGN_CAP");
  });

  it("a back view queued or running already counts", () => {
    assert.equal(shopperSpend([front("a"), back("a", "queued", [])], "a"), 2);
    assert.equal(shopperSpend([front("a"), back("a", "pending", [])], "a"), 2);
  });

  it("with every front tried on, the campaign cap leaves no back view", () => {
    const fronts = ["a", "b", "c", "d", "e"].map((d) => front(d));
    assert.equal(fronts.length, PER_SHOPPER_PER_CAMPAIGN);
    assert.equal(refusal(fronts, "a"), "SHOPPER_CAP"); // the back of "a" can't start
    assert.equal(refusal(fronts.slice(0, 4), "a"), null);
    assert.equal(refusal([...fronts.slice(0, 4), back("a")], "b"), "SHOPPER_CAP");
  });

  it("a failed or flagged back view doesn't count against the shopper", () => {
    assert.equal(shopperSpend([front("a"), back("a", "failed", [])], "a"), 1);
    assert.equal(shopperSpend([front("a"), back("a", "suspect", ["tryon.suspect"])], "a"), 1);
  });

  it("a finished mock back view spends nothing and counts nothing", () => {
    assert.equal(shopperSpend([back("a", "done", [])]), 0);
  });

  it("a charged back view still counts after the photo is deleted", () => {
    assert.equal(shopperSpend([back("a", "failed", ["tryon.success"])]), 1);
  });

  it("the global stop still applies to back views", () => {
    assert.equal(
      capRefusal({ perDesign: 1, perShopper: 1, perIp: 0, perCampaign: 0, campaignCap: 100, creditsStopped: true }),
      "CREDIT_STOP",
    );
  });
});
