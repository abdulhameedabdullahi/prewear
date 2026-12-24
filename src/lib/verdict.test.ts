import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CLOSING_WINDOW_HOURS,
  DROP_MAX_BUY_SHARE,
  DROP_MAX_DEPOSIT_SHARE,
  MAYBE_TO_BUY_RATIO,
  MIN_MAYBE_SHARE,
  MIN_TRYONS,
  verdictFor,
  verdictHeadline,
  type VerdictInput,
} from "./verdict.ts";

const NOW = new Date("2026-12-24T12:00:00Z");
const live = { status: "live" as const, closesAt: "2027-01-20T00:00:00Z" };
const closed = { status: "closed" as const, closesAt: "2026-12-20T00:00:00Z" };
const hoursFromNow = (h: number) => new Date(NOW.getTime() + h * 3_600_000);

// A design with no strong signal either way: "keep collecting" while live.
const base: VerdictInput = { threshold: 10, tryons: 20, buy: 3, maybe: 3, deposits: 1, topSize: null, topColour: null };
const v = (over: Partial<VerdictInput>, campaign: { status: "live" | "closed" | "draft"; closesAt: string | Date } = live) =>
  verdictFor({ ...base, ...over }, campaign, NOW);

describe("verdictFor", () => {
  it("the base case keeps collecting and says how many more deposits are needed", () => {
    const r = v({});
    assert.equal(r.kind, "keep");
    assert.equal(r.label, "Keep collecting");
    assert.equal(r.tone, "neutral");
    assert.equal(r.reason, "1 of 10 deposits: 9 more needed to make it.");
  });

  describe("MAKE", () => {
    it("at exactly the threshold", () => {
      const r = v({ deposits: 10, topSize: "M", topColour: "Emerald" });
      assert.equal(r.kind, "make");
      assert.equal(r.tone, "success");
      assert.equal(r.reason, "10 deposits, reaching your threshold of 10. Mostly M in Emerald.");
    });
    it("not one deposit below it", () => assert.notEqual(v({ deposits: 9 }).kind, "make"));
    it("even with fewer than MIN_TRYONS try-ons: paid deposits beat the data rule", () => {
      assert.equal(v({ threshold: 5, deposits: 5, tryons: MIN_TRYONS - 1 }).kind, "make");
    });
    it("leaves out the size and colour when there are none", () => {
      assert.equal(v({ deposits: 12 }).reason, "12 deposits, reaching your threshold of 10.");
    });
  });

  describe("Not enough data yet", () => {
    it(`below ${MIN_TRYONS} shoppers who tried it on`, () => {
      const r = v({ tryons: MIN_TRYONS - 1, buy: 0, maybe: 9 });
      assert.equal(r.kind, "not_enough");
      assert.equal(r.tone, "neutral");
      assert.match(r.reason, /^9 of the 10 shoppers needed have tried it on, with 1 deposit\./);
    });
    it(`but not at exactly ${MIN_TRYONS}`, () => assert.notEqual(v({ tryons: MIN_TRYONS }).kind, "not_enough"));
    it("comes before DROP, even on a closed campaign", () => {
      assert.equal(v({ tryons: 3, buy: 0, maybe: 0, deposits: 0 }, closed).kind, "not_enough");
    });
  });

  describe("CHANGE: maybes outnumber buys", () => {
    it(`at exactly ${MAYBE_TO_BUY_RATIO} maybes per buy`, () => {
      const r = v({ tryons: 20, buy: 3, maybe: 6, deposits: 2, topSize: "L", topColour: "Indigo" });
      assert.equal(r.kind, "change");
      assert.equal(r.tone, "warning");
      assert.equal(
        r.reason,
        "6 maybes but only 2 deposits. People like it but aren’t sure. Try another colour, price or length. Those who reserved chose mostly L in Indigo.",
      );
    });
    it("not one maybe short of the ratio", () => assert.equal(v({ tryons: 20, buy: 3, maybe: 5 }).kind, "keep"));
    it(`needs maybes to be at least ${MIN_MAYBE_SHARE * 100}% of try-ons`, () => {
      assert.equal(v({ tryons: 20, buy: 0, maybe: 5 }).kind, "change"); // exactly 25%
      assert.equal(v({ tryons: 20, buy: 0, maybe: 4 }).kind, "keep"); // 20%: most said no
    });
    it("no maybes and no buys is never CHANGE", () => assert.notEqual(v({ buy: 0, maybe: 0 }).kind, "change"));
  });

  describe("CHANGE: strong interest, few deposits", () => {
    it("when buy + maybe reaches the threshold", () => {
      const r = v({ tryons: 20, buy: 6, maybe: 4, deposits: 2 });
      assert.equal(r.kind, "change");
      assert.match(r.reason, /^6 would buy and 4 maybe, more than your threshold of 10, but only 2 deposits\./);
    });
    it("not one short of it", () => assert.equal(v({ tryons: 20, buy: 6, maybe: 3, deposits: 2 }).kind, "keep"));
    it("comes before DROP on a closed campaign", () => {
      assert.equal(v({ tryons: 60, buy: 6, maybe: 4, deposits: 0 }, closed).kind, "change");
    });
  });

  describe("DROP", () => {
    const weak = { tryons: 20, buy: 3, maybe: 3, deposits: 2 }; // 2 < 3 deposits, 15% < 20% buys
    it("when the campaign has closed", () => {
      const r = v(weak, closed);
      assert.equal(r.kind, "drop");
      assert.equal(r.tone, "error");
      assert.equal(r.reason, "The campaign closed with 2 of 10 deposits, and only 3 of 20 shoppers (15%) would buy.");
    });
    it(`within ${CLOSING_WINDOW_HOURS} hours of closing`, () => {
      const r = v(weak, { status: "live", closesAt: hoursFromNow(CLOSING_WINDOW_HOURS) });
      assert.equal(r.kind, "drop");
      assert.match(r.reason, /^The campaign closes within a day/);
    });
    it("judged as of the closing time itself (the demo's view)", () => {
      const r = v(weak, { status: "live", closesAt: NOW });
      assert.equal(r.kind, "drop");
      assert.equal(r.reason, "At closing it has 2 of 10 deposits, and only 3 of 20 shoppers (15%) would buy.");
    });
    it("not while it has longer than that to run", () => {
      const later = new Date(hoursFromNow(CLOSING_WINDOW_HOURS).getTime() + 1);
      assert.equal(v(weak, { status: "live", closesAt: later }).kind, "keep");
    });
    it(`not at ${DROP_MAX_DEPOSIT_SHARE * 100}% of the threshold in deposits`, () => {
      assert.equal(v({ ...weak, deposits: 3 }, closed).kind, "keep");
    });
    it(`not when ${DROP_MAX_BUY_SHARE * 100}% of try-ons would buy`, () => {
      assert.equal(v({ ...weak, buy: 4, maybe: 2 }, closed).kind, "keep"); // 4 of 20 = 20%
    });
  });
});

describe("verdictHeadline", () => {
  const d = (title: string, kind: "make" | "change" | "drop" | "keep" | "not_enough", status = "active") => ({
    title,
    status,
    verdict: { kind, label: "", reason: "", tone: "neutral" as const },
  });
  it("summarises every verdict in Make, Change, Drop order", () => {
    assert.equal(
      verdictHeadline([d("A", "change"), d("B", "make"), d("C", "keep"), d("D", "drop"), d("E", "change")]),
      "Make B. Change A and E. Drop D.",
    );
  });
  it("lists three or more names with commas", () => {
    assert.equal(verdictHeadline([d("A", "make"), d("B", "make"), d("C", "make")]), "Make A, B and C.");
  });
  it("leaves out designs already in production or dropped", () => {
    assert.equal(verdictHeadline([d("A", "make", "producing"), d("B", "drop", "cancelled"), d("C", "change")]), "Change C.");
  });
  it("says so when nothing is decided", () => {
    assert.equal(verdictHeadline([d("A", "keep"), d("B", "not_enough")]), "Keep collecting: no design has a clear verdict yet.");
    assert.equal(verdictHeadline([d("A", "not_enough")]), "Not enough data yet: share the link to get more try-ons.");
    assert.equal(verdictHeadline([d("A", "make", "producing")]), "Every design has a decision.");
    assert.equal(verdictHeadline([]), "No designs yet.");
  });
});
