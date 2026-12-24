import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MIN_EFFECT_ANSWERS, cashGap, productionWhatsappLink, tryonEffect, type AfterChoice, type BeforeChoice } from "./report.ts";

const a = (before: BeforeChoice | null, after: AfterChoice | null) => ({ before, after });
const times = <T>(n: number, x: T) => Array.from({ length: n }, () => x);

describe("tryonEffect", () => {
  it("counts only shoppers who answered both before and after", () => {
    const r = tryonEffect([a("yes", "buy"), a(null, "buy"), a("no", null), a(null, null)]);
    assert.equal(r.n, 1);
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
      { n: r.n, buyBefore: r.buyBefore, buyAfter: r.buyAfter, up: r.movedUp, down: r.movedDown },
      { n: 7, buyBefore: 3, buyAfter: 3, up: 2, down: 2 },
    );
  });

  it("says when nobody has answered both", () => {
    const r = tryonEffect([a("yes", null)]);
    assert.equal(r.enough, false);
    assert.equal(r.summary, "No shopper has answered both before and after the try-on yet.");
  });

  it(`below ${MIN_EFFECT_ANSWERS} answers: raw counts, "too few", no percentages`, () => {
    const r = tryonEffect([a("no", "buy"), a("maybe", "buy"), a("yes", "no"), a("no", "no")]);
    assert.equal(r.enough, false);
    assert.equal(
      r.summary,
      "Too few answers to judge yet: 4 shoppers answered both. Would buy: 1 from the sample photo, 2 after the try-on. 2 moved up, 1 moved down.",
    );
    assert.doesNotMatch(r.summary, /%/);
  });

  it(`at ${MIN_EFFECT_ANSWERS} answers: the full sentence with percentages`, () => {
    const r = tryonEffect([...times(3, a("no", "buy")), a("yes", "buy"), a("yes", "no")]);
    assert.equal(r.enough, true);
    assert.equal(
      r.summary,
      "After seeing themselves in it, 3 of 5 shoppers moved up to “I’d buy this”; 1 moved down. Would buy: 40% from the sample photo, 80% after the try-on.",
    );
  });

  it("matches the spec's example", () => {
    const r = tryonEffect([...times(7, a("maybe", "buy")), a("yes", "no"), ...times(10, a("no", "no"))]);
    assert.match(r.summary, /^After seeing themselves in it, 7 of 18 shoppers moved up to “I’d buy this”; 1 moved down\./);
  });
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
