import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DROP_MAX_BUY_SHARE,
  DROP_MAX_DEPOSIT_SHARE,
  DROP_MIN_TRYONS,
  MIN_BUYERS_FOR_COLOUR,
  MIN_TRYONS_FOR_CHANGE,
  colourAdvice,
  PACE_MIN_DAYS,
  projectedPieces,
  targetOf,
  verdictFor,
  verdictHeadline,
  type CampaignTiming,
  type VerdictInput,
} from "./verdict.ts";

const DAY = 86_400_000;
const NOW = new Date("2026-12-24T12:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
// Live for 10 days, 10 days to go: the pace projection doubles the pieces so far.
const open: CampaignTiming = { status: "live", closesAt: at(10), startedAt: at(-10) };
const closed: CampaignTiming = { status: "closed", closesAt: at(-1), startedAt: at(-21) };

// target 20 (minimum order 20, break-even 12). Quiet but on pace: 10 pieces, projected 20.
const base: VerdictInput = { minOrder: 20, breakEven: 12, tryons: 12, buy: 4, maybe: 3, pieces: 10, topSize: null, topColour: null };
const v = (over: Partial<VerdictInput>, c: CampaignTiming = open) => verdictFor({ ...base, ...over }, c, NOW);

describe("target", () => {
  it("is the larger of the minimum order and break-even", () => {
    assert.equal(targetOf({ minOrder: 20, breakEven: 12 }), 20);
    assert.equal(targetOf({ minOrder: 6, breakEven: 15 }), 15);
  });
});

describe("MAKE: deposits always count", () => {
  it("at exactly the target, open or closed", () => {
    for (const c of [open, closed]) {
      const r = v({ pieces: 20, topSize: "M", topColour: "Emerald" }, c);
      assert.equal(r.kind, "make");
      assert.equal(r.tone, "success");
      assert.equal(r.reason, "20 pieces reserved, reaching your target of 20 (minimum order 20, break-even 12). Mostly M in Emerald.");
    }
  });
  it("whatever n is, even with no try-ons", () => assert.equal(v({ pieces: 20, tryons: 0, buy: 0, maybe: 0 }).kind, "make"));
  it("uses break-even when it is the larger number", () => {
    assert.equal(v({ minOrder: 6, breakEven: 15, pieces: 15 }).kind, "make");
    assert.notEqual(v({ minOrder: 6, breakEven: 15, pieces: 14 }).kind, "make");
  });
  it("not one piece short", () => assert.notEqual(v({ pieces: 19 }).kind, "make"));
  it("states one target when both numbers agree", () => {
    assert.equal(v({ minOrder: 10, breakEven: 10, pieces: 10 }).reason, "10 pieces reserved, reaching your target of 10.");
  });
});

describe("campaign open", () => {
  it("base case: on pace, keep collecting", () => {
    const r = v({});
    assert.equal(r.kind, "keep");
    assert.equal(r.tone, "neutral");
    assert.match(r.reason, /^10 pieces reserved of your target of 20 .*: 10 more needed to make it\.$/);
  });

  describe("CHANGE (provisional)", () => {
    it("when buy + maybe reach the target, from 8 valid try-ons", () => {
      const r = v({ tryons: MIN_TRYONS_FOR_CHANGE, buy: 12, maybe: 8 });
      assert.equal(r.kind, "change");
      assert.equal(r.provisional, true);
      assert.equal(r.label, "Change (provisional)");
      assert.match(r.reason, /^12 would buy and 8 maybe, enough for your target of 20/);
    });
    it("when maybes are at least twice the buys", () => {
      const r = v({ buy: 3, maybe: 6 });
      assert.equal(r.kind, "change");
      assert.match(r.reason, /^6 maybes against 3 “I’d buy this”, and 10 pieces reserved\./);
    });
    it("not one maybe short of 2:1", () => assert.equal(v({ buy: 3, maybe: 5 }).kind, "keep"));
    it("not one short of the target in interest", () => assert.equal(v({ buy: 12, maybe: 7 }).kind, "keep"));
    it("never with fewer than 8 valid try-ons", () => {
      assert.equal(v({ tryons: MIN_TRYONS_FOR_CHANGE - 1, buy: 0, maybe: 7 }).kind, "keep");
    });
    it("no maybes and no buys is not interest", () => assert.notEqual(v({ buy: 0, maybe: 0 }).kind, "change"));
  });

  describe("TARGET AT RISK", () => {
    it("when the pace so far can't reach the target by closing", () => {
      const r = v({ pieces: 9 }); // 9 + 9/10 × 10 = 18 < 20
      assert.equal(r.kind, "at_risk");
      assert.equal(r.tone, "warning");
      assert.match(r.reason, /At this pace it reaches about 18 by closing\. Consider changing it or dropping it\.$/);
    });
    it("not when the pace lands exactly on the target", () => assert.equal(v({ pieces: 10 }).kind, "keep"));
    it(`not in the first ${PACE_MIN_DAYS} days`, () => {
      const young = { ...open, startedAt: new Date(NOW.getTime() - PACE_MIN_DAYS * DAY + 1) };
      assert.equal(v({ pieces: 0 }, young).kind, "keep");
      assert.equal(v({ pieces: 0 }, { ...open, startedAt: at(-PACE_MIN_DAYS) }).kind, "at_risk");
    });
    it("not without a start date", () => assert.equal(v({ pieces: 0 }, { ...open, startedAt: null }).kind, "keep"));
    it("CHANGE comes first", () => assert.equal(v({ pieces: 1, buy: 1, maybe: 5 }).kind, "change"));
  });

  it("DROP never fires before close, however weak", () => {
    assert.notEqual(v({ pieces: 0, tryons: 40, buy: 0, maybe: 0 }).kind, "drop");
  });
});

describe("campaign closed", () => {
  const weak = { pieces: 5, tryons: 20, buy: 3, maybe: 2 }; // 5 < 6 pieces, 15% < 20% buys
  it("clear DROP: few deposits, enough try-ons, few buys", () => {
    const r = v(weak, closed);
    assert.equal(r.kind, "drop");
    assert.equal(r.tone, "error");
    assert.equal(
      r.reason,
      "Closed with 5 pieces reserved of your target of 20 (minimum order 20, break-even 12), and only 3 of 20 shoppers (15%) would buy.",
    );
  });
  it(`clear DROP needs deposits under ${DROP_MAX_DEPOSIT_SHARE * 100}% of the target`, () => {
    assert.match(v({ ...weak, pieces: 6 }, closed).reason, /^Closed without reaching/);
  });
  it(`clear DROP needs ${DROP_MIN_TRYONS} valid try-ons`, () => {
    assert.match(v({ ...weak, tryons: DROP_MIN_TRYONS - 1 }, closed).reason, /^Closed without reaching/);
  });
  it(`clear DROP needs buys under ${DROP_MAX_BUY_SHARE * 100}% of try-ons`, () => {
    assert.match(v({ ...weak, buy: 4, maybe: 1 }, closed).reason, /^Closed without reaching/); // 4 of 20 = 20%
  });
  it("clear DROP beats CHANGE", () => assert.equal(v({ ...weak, buy: 1, maybe: 5 }, closed).kind, "drop"));
  it("CHANGE when interest was strong but deposits fell short", () => {
    const r = v({ pieces: 12, buy: 3, maybe: 7 }, closed);
    assert.equal(r.kind, "change");
    assert.equal(r.provisional, false);
    assert.match(r.reason, /^Closed short of your target of 20 .*\. 7 maybes against 3/);
  });
  it("never CHANGE with fewer than 8 valid try-ons", () => {
    assert.equal(v({ pieces: 12, tryons: 7, buy: 3, maybe: 7 }, closed).kind, "drop");
  });
  it("otherwise DROP: closed without reaching the target", () => {
    const r = v({ pieces: 12, buy: 5, maybe: 3 }, closed);
    assert.equal(r.kind, "drop");
    assert.equal(r.reason, "Closed without reaching your target of 20 (minimum order 20, break-even 12): 12 pieces reserved.");
  });
  it("a live campaign past its closing date is judged as closed", () => {
    assert.equal(v(weak, { ...open, closesAt: NOW }).kind, "drop");
  });
});

describe("projectedPieces", () => {
  it("extends the pace so far to the closing date", () => assert.equal(projectedPieces(10, open, NOW), 20));
  it("adds nothing once closed", () => assert.equal(projectedPieces(10, { ...open, closesAt: at(-1) }, NOW), 10));
});

describe("verdictHeadline", () => {
  const d = (title: string, kind: "make" | "change" | "drop" | "keep" | "at_risk", status = "active") => ({
    title,
    status,
    verdict: { kind, label: "", reason: "", tone: "neutral" as const, provisional: false },
  });
  it("summarises every verdict in Make, Change, Drop order, then any at risk", () => {
    assert.equal(
      verdictHeadline([d("A", "change"), d("B", "make"), d("C", "keep"), d("D", "drop"), d("E", "change"), d("F", "at_risk")]),
      "Make B. Change A and E. Drop D. F: target at risk.",
    );
  });
  it("lists three or more names with commas", () => {
    assert.equal(verdictHeadline([d("A", "make"), d("B", "make"), d("C", "make")]), "Make A, B and C.");
  });
  it("leaves out designs already in production or dropped", () => {
    assert.equal(verdictHeadline([d("A", "make", "producing"), d("B", "drop", "cancelled"), d("C", "change")]), "Change C.");
  });
  it("says so when nothing is decided", () => {
    assert.equal(verdictHeadline([d("A", "keep")]), "Keep collecting: no design has a clear verdict yet.");
    assert.equal(verdictHeadline([d("A", "make", "producing")]), "Every design has a decision.");
    assert.equal(verdictHeadline([]), "No designs yet.");
  });
});

describe("CHANGE: buyers prefer another colour than the sampled one", () => {
  const buyers = (counts: Record<string, number>, unnamed = 0) => [
    ...Object.entries(counts).flatMap(([c, n]) => Array.from({ length: n }, () => c)),
    ...Array.from({ length: unnamed }, () => null),
  ];

  it("says which colour, with the numbers", () => {
    assert.equal(
      colourAdvice(buyers({ Emerald: 9, Mustard: 5 }), "Mustard"),
      "9 of 14 who’d buy prefer Emerald, but you sampled it in Mustard. Consider making it in Emerald.",
    );
  });

  it("counts only buyers who chose a colour, in any letter case", () => {
    assert.equal(
      colourAdvice(buyers({ emerald: 4, Mustard: 2 }, 10), "Mustard"),
      "4 of 6 who’d buy prefer emerald, but you sampled it in Mustard. Consider making it in emerald.",
    );
  });

  it("nothing when the favourite is the sampled colour", () => {
    assert.equal(colourAdvice(buyers({ Mustard: 9, Emerald: 5 }), "mustard"), null);
  });

  it("nothing with too few colour answers or no clear favourite", () => {
    assert.equal(colourAdvice(buyers({ Emerald: MIN_BUYERS_FOR_COLOUR - 1 }), "Mustard"), null);
    assert.equal(colourAdvice(buyers({ Emerald: 4, Mustard: 3, Rust: 3 }), "Mustard"), null); // 4 of 10 < half
    assert.equal(colourAdvice(buyers({ Emerald: 9 }), null), null);
  });

  const note = "9 of 14 who’d buy prefer Emerald, but you sampled it in Mustard. Consider making it in Emerald.";

  it("turns a quiet open design into CHANGE (provisional), naming the colour", () => {
    const r = v({ pieces: 4, colourNote: note });
    assert.equal(r.kind, "change");
    assert.equal(r.provisional, true);
    assert.match(r.reason, /Consider making it in Emerald\.$/);
  });

  it("is added to an interest-based CHANGE", () => {
    const r = v({ buy: 2, maybe: 9, pieces: 2, colourNote: note });
    assert.equal(r.kind, "change");
    assert.match(r.reason, /maybes against 2/);
    assert.match(r.reason, /prefer Emerald/);
  });

  it("never outranks MAKE, and needs enough try-ons", () => {
    assert.equal(v({ pieces: 20, colourNote: note }).kind, "make");
    assert.notEqual(v({ pieces: 4, tryons: MIN_TRYONS_FOR_CHANGE - 1, colourNote: note }).kind, "change");
  });

  it("after close: CHANGE instead of a plain drop, but a clear DROP stays a drop", () => {
    assert.equal(v({ pieces: 8, buy: 6, maybe: 1, colourNote: note }, closed).kind, "change");
    const clear = v({ pieces: 1, tryons: DROP_MIN_TRYONS, buy: 1, maybe: 0, colourNote: note }, closed);
    assert.equal(clear.kind, "drop");
  });
});
