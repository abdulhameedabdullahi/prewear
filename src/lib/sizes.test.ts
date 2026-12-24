import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MADE_TO_MEASURE,
  outsideSampleNote,
  pieceMatrix,
  sizeChoices,
  sizeCurve,
  sizeGroup,
  sizeNumber,
  type SizeRow,
} from "./sizes.ts";
import { sizeGroupEffects, type EffectAnswer } from "./report.ts";

const SIZES = ["8", "10", "12", "14", "16", "18", "20"];
const dep = (size: string | null, quantity = 1) => ({ size, quantity });
const rows = (pieces: Record<string, number>, sample: string | null = "10"): SizeRow[] =>
  sizeCurve({ sizes: SIZES, sampleSize: sample, buyerSizes: [], deposits: Object.entries(pieces).map(([s, q]) => dep(s, q)) });

test("the size curve counts would-buy and pieces per size, in the designer's order", () => {
  const curve = sizeCurve({
    sizes: ["S", "M", "L"],
    sampleSize: "m",
    buyerSizes: ["M", "m", "L", null, "XXL"],
    deposits: [dep("M", 2), dep("L"), dep(null, 3)],
  });
  assert.deepEqual(curve, [
    { size: "S", wouldBuy: 0, pieces: 0, isSample: false },
    { size: "M", wouldBuy: 2, pieces: 2, isSample: true },
    { size: "L", wouldBuy: 1, pieces: 1, isSample: false },
  ]);
});

test("demand well above the sample: the tightest cut point holding half the pieces", () => {
  // 9 pieces: 10:1, 12:1, 14:1, 16:3, 18:2, 20:1 → 16 and above holds 6.
  const note = outsideSampleNote(rows({ "10": 1, "12": 1, "14": 1, "16": 3, "18": 2, "20": 1 }));
  assert.equal(note, "6 of 9 pieces reserved are size 16 and above. Your sample is a size 10. Cut more large sizes.");
});

test("demand well below the sample says to cut more small sizes", () => {
  const note = outsideSampleNote(rows({ "8": 4, "10": 1, "14": 1, "16": 1, "18": 1 }, "14"));
  assert.equal(note, "4 of 8 pieces reserved are size 8 and below. Your sample is a size 14. Cut more small sizes.");
});

test("no note when demand sits around the sample size", () => {
  assert.equal(outsideSampleNote(rows({ "10": 4, "12": 3, "14": 1 })), null); // one step up is normal grading
});

test("no note with too few pieces, or without a sample size", () => {
  assert.equal(outsideSampleNote(rows({ "18": 2, "20": 2 })), null); // 4 < 5
  assert.equal(outsideSampleNote(rows({ "18": 5, "20": 5 }, null)), null);
});

test("sizes map to groups: numbers, UK prefixes and letters", () => {
  assert.equal(sizeNumber("UK 16"), 16);
  assert.equal(sizeNumber("2XL"), 20);
  assert.equal(sizeNumber("Free size"), null);
  assert.equal(sizeGroup("12"), "small");
  assert.equal(sizeGroup("14"), "mid");
  assert.equal(sizeGroup("18"), "mid");
  assert.equal(sizeGroup("20"), "large");
  assert.equal(sizeGroup("M"), "small");
  assert.equal(sizeGroup("XL"), "mid");
  assert.equal(sizeGroup("XXL"), "large");
  assert.equal(sizeGroup(null), null);
});

test("size choices merge the designers' lists without repeats", () => {
  assert.deepEqual(sizeChoices([["8", "10"], ["S", "M"], ["m", "10", "L"]]), ["8", "10", "S", "M", "L"]);
});

test("pieces by size and colour, with made to measure last", () => {
  const m = pieceMatrix(
    [
      { size: "M", colour: "Emerald", quantity: 2 },
      { size: "m", colour: "emerald", quantity: 1 },
      { size: "L", colour: "Mustard", quantity: 1 },
      { size: null, colour: "Emerald", quantity: 1, custom: true },
    ],
    ["S", "M", "L"],
    ["Emerald", "Mustard"],
  );
  assert.deepEqual(m.sizes, ["M", "L", MADE_TO_MEASURE]);
  assert.deepEqual(m.colours, ["Emerald", "Mustard"]);
  assert.equal(m.cells.M.Emerald, 3);
  assert.equal(m.cells.L.Mustard, 1);
  assert.equal(m.sizeTotals[MADE_TO_MEASURE], 1);
  assert.equal(m.colourTotals.Emerald, 4);
  assert.equal(m.total, 5);
});

const answer = (size: string | null, before: EffectAnswer["before"], after: EffectAnswer["after"]) => ({
  size,
  before,
  after,
  passedTryon: true,
  deposited: false,
});

test("Sample vs. you by size group: raw counts at 5 or more answers", () => {
  const answers = [
    ...Array.from({ length: 3 }, () => answer("16", "no", "buy")),
    ...Array.from({ length: 2 }, () => answer("18", "yes", "buy")),
    answer("10", "no", "buy"),
  ];
  const [small, mid, large] = sizeGroupEffects(answers);
  assert.equal(mid.n, 5);
  assert.equal(mid.enough, true);
  assert.equal(mid.movedUp, 3);
  assert.match(mid.summary, /^5 shoppers in sizes 14–18: 3 moved up/);
  assert.doesNotMatch(mid.summary, /%/); // raw counts only
  assert.equal(small.n, 1);
  assert.equal(large.n, 0);
});

test("Sample vs. you by size group: under 5, only 'too few answers', no breakdown", () => {
  const [small] = sizeGroupEffects([answer("10", "no", "buy"), answer("8", "yes", "no")]);
  assert.equal(small.enough, false);
  assert.equal(small.summary, "Too few answers in sizes up to 12 to show yet (2 of the 5 needed).");
});
