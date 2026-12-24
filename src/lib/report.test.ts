import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EFFECT_LABEL, MIN_EFFECT_ANSWERS, cashGap, productionWhatsappLink, tryonEffect, type AfterChoice, type BeforeChoice } from "./report.ts";

/** One shopper: before answer, after answer, passed try-on (default yes), deposit (default no). */
const a = (before: BeforeChoice | null, after: AfterChoice | null, passedTryon = true, deposited = false) => ({
  before,
  after,
  passedTryon,
  deposited,
});
const times = <T>(n: number, x: T) => Array.from({ length: n }, () => x);

describe("tryonEffect", () => {
  it("counts everyone who rated the sample photo and saw a passed try-on, even if they left", () => {
    const r = tryonEffect([a("yes", "buy"), a(null, "buy"), a("no", null), a(null, null)]);
    assert.equal(r.n, 2);
    assert.equal(r.left, 1);
    assert.equal(r.unchanged, 2);
  });

  it("leaves out shoppers whose try-on didn't pass the checks, and says how many", () => {
    const r = tryonEffect([a("no", "buy"), a("no", "buy", false), a("maybe", null, false)]);
    assert.equal(r.n, 1);
    assert.equal(r.movedUp, 1);
    assert.equal(r.noValidTryon, 2);
  });

  it("counts leaving before answering again as no change, never as a move", () => {
    const r = tryonEffect([a("yes", null), a("maybe", null), a("no", null)]);
    assert.deepEqual(
      { n: r.n, up: r.movedUp, down: r.movedDown, unchanged: r.unchanged, left: r.left, buyBefore: r.buyBefore, buyAfter: r.buyAfter },
      { n: 3, up: 0, down: 0, unchanged: 3, left: 3, buyBefore: 1, buyAfter: 1 },
    );
    assert.match(r.summary, /3 didn’t change \(3 left before answering again\)/);
  });

  it("counts moves up (No/Maybe → Buy) and down (Yes → Maybe/No)", () => {
    const r = tryonEffect([
      a("no", "buy"),
      a("maybe", "buy"),
      a("yes", "maybe"),
      a("yes", "no"),
      a("yes", "buy"), // stayed at buy
      a("no", "maybe"), // moved, but not to buy
      a("maybe", "no"),
    ]);
    assert.deepEqual(
      { n: r.n, buyBefore: r.buyBefore, buyAfter: r.buyAfter, up: r.movedUp, down: r.movedDown, unchanged: r.unchanged },
      { n: 7, buyBefore: 3, buyAfter: 3, up: 2, down: 2, unchanged: 3 },
    );
  });

  it("says when nobody is in the comparison yet", () => {
    const r = tryonEffect([a("yes", null, false), a(null, "buy")]);
    assert.equal(r.n, 0);
    assert.equal(r.summary, "No shopper has rated the sample photo and then seen a try-on of themselves yet.");
    assert.equal(r.depositsLine, "");
  });

  it(`below ${MIN_EFFECT_ANSWERS}: raw counts, "too few", no percentages`, () => {
    const r = tryonEffect([...times(4, a("no", "buy")), a("maybe", "buy"), a("yes", "no"), a("no", "no"), a("yes", null), a("no", null)]);
    assert.equal(r.n, 9);
    assert.equal(r.enough, false);
    assert.equal(
      r.summary,
      "Too few to judge yet: 9 shoppers rated the sample photo, then saw themselves in it. 5 moved up to “I’d buy this”, 1 moved down, 3 didn’t change (2 left before answering again). Would buy: 2 from the sample photo, 6 after the try-on.",
    );
    assert.doesNotMatch(r.summary, /%/);
  });

  it(`at ${MIN_EFFECT_ANSWERS}: percentages, with everyone who left in the denominator`, () => {
    const r = tryonEffect([...times(3, a("no", "buy")), a("yes", "buy"), a("yes", "no"), ...times(3, a("no", "no")), ...times(2, a("maybe", null))]);
    assert.equal(r.n, 10);
    assert.equal(r.enough, true);
    assert.equal(
      r.summary,
      "Of 10 shoppers who rated the sample photo, then saw themselves in it: 3 moved up to “I’d buy this”, 1 moved down, 6 didn’t change (2 left before answering again). Would buy: 20% from the sample photo, 40% after the try-on.",
    );
  });

  it("reports deposits apart, only among the shoppers in the comparison", () => {
    const r = tryonEffect([a("no", "buy", true, true), a("yes", "buy", true, true), a("maybe", "maybe"), a("yes", "buy", false, true)]);
    assert.equal(r.deposited, 2);
    assert.equal(r.depositsLine, "Deposits, the stronger signal: 2 of these 3 paid one.");
  });

  it("labels the effect as stated intent, not sales", () => assert.equal(EFFECT_LABEL, "Change in stated intent (self-reported), not sales."));
});

describe("productionWhatsappLink", () => {
  const msg = { design: "Ankara wrap dress", brand: "Adaeze Studio", deposit: "₦9,000" };
  it("pre-fills the production message", () => {
    const url = new URL(productionWhatsappLink("+234 703 045 1675", msg)!);
    assert.equal(url.origin + url.pathname, "https://wa.me/2347030451675");
    assert.equal(
      url.searchParams.get("text"),
      "Good news! Ankara wrap dress from Adaeze Studio is going into production. Your deposit of ₦9,000 is confirmed. We’ll message you about delivery.",
    );
  });
  it("adds Nigeria's country code to a local 0803… number", () => {
    assert.match(productionWhatsappLink("0803 123 4567", msg)!, /^https:\/\/wa\.me\/2348031234567\?/);
  });
  it("gives no link without a usable number", () => {
    assert.equal(productionWhatsappLink(null, msg), null);
    assert.equal(productionWhatsappLink("12345", msg), null);
    assert.equal(productionWhatsappLink("+234 000 000 0000", msg), null);
  });
});

describe("cashGap", () => {
  it("shows pieces, money collected and money still needed", () => {
    assert.equal(
      cashGap({ pieces: 15, committedNgn: 135_000, moneyNeededNgn: 429_000 }),
      "15 pieces committed · ₦135,000 collected · ₦294,000 still needed before production",
    );
  });
  it("never shows a negative amount still needed", () => {
    assert.match(cashGap({ pieces: 20, committedNgn: 500_000, moneyNeededNgn: 400_000 }), /₦0 still needed/);
  });
  it("shows pieces only without the designer's own money figure", () => {
    assert.equal(cashGap({ pieces: 1, committedNgn: 9_000, moneyNeededNgn: null }), "1 piece committed");
  });
});
