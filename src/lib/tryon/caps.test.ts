import { describe, it } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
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
