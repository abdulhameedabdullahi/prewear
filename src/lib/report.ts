// Pure report logic: no database, no server-only imports, so it is unit-tested and shared with
// the dashboard. The data comes from report-data.ts.
import type { Verdict } from "./verdict.ts";
import type { WantedColour } from "./palette.ts";
import { formatNaira } from "./format.ts";
import { SIZE_GROUPS, SIZE_GROUP_MIN_ANSWERS, sizeGroup, type PieceMatrix, type SizeGroupKey, type SizeRow } from "./sizes.ts";

export type BeforeChoice = "yes" | "maybe" | "no";
export type AfterChoice = "buy" | "maybe" | "no";
export type DesignStatus = "active" | "producing" | "cancelled";

export type DesignStats = {
  id: string;
  title: string;
  status: DesignStatus;
  /** Clothsy refused the garment photo (GARMENT_REJECTED): shoppers can't try it on. */
  tryonBlocked: boolean;
  /** Exposure: shoppers who saw this design (rated it before the try-on, or opened it after). */
  saw: number;
  /** Shoppers who shared their own try-on of it from the phone's share sheet (counts only, never who). */
  shared: number;
  /** Shoppers who saved their own try-on of it to their phone. */
  saved: number;
  priceNgn: number;
  minOrder: number;
  breakEven: number;
  /** max(minimum order, break-even), in pieces. */
  target: number;
  moneyNeededNgn: number | null;
  /** Distinct shoppers with a valid (finished, checked) try-on of this design. */
  tryons: number;
  /** Below MIN_TRYONS_FOR_STATS valid try-ons the reaction statistics show "Not enough data". */
  statsEnough: boolean;
  buy: number;
  maybe: number;
  no: number;
  /** Pieces with paid, unrefunded deposits (a shopper can reserve more than one). */
  pieces: number;
  /** People with paid, unrefunded deposits. */
  depositors: number;
  committedNgn: number;
  topSize: string | null;
  topColour: string | null;
  /** A colour to add or switch to (verdict.ts colourAdvice), or null. */
  colourNote: string | null;
  /** Which offered colour to make most of (verdict.ts colourAdvice), or null. */
  produceNote: string | null;
  /** "Colours customers want": interested shoppers' colour choices, most wanted first. */
  wantedColours: WantedColour[];
  customCount: number;
  score: number;
  effect: TryonEffect;
  /** "Sample vs. you" for each size group (by the shopper's own stated size), raw counts only. */
  sizeGroups: SizeGroupEffect[];
  /** The size the physical sample was made in, if the designer gave it. */
  sampleSize: string | null;
  /** Would buy and pieces reserved, per size on the designer's list. */
  sizeCurve: SizeRow[];
  /** "6 of 9 pieces reserved are size 16 and above…", or null. */
  sizeNote: string | null;
  /** Pieces to cut, by size and colour (paid deposits). */
  pieceMatrix: PieceMatrix;
  verdict: Verdict;
};

export type Report = {
  linkOpens: number;
  shoppers: number;
  designs: DesignStats[];
  recommendation: string;
  /** Every number on a demo campaign comes from seeded sample shoppers. */
  sample: boolean;
  campaign: { title: string; brand: string; status: "draft" | "live" | "closed"; closesAt: string };
};

/**
 * Below this many shoppers in the comparison, the try-on effect shows raw counts only: with
 * fewer, one shopper is 10 percentage points or more, and a percentage would look more certain
 * than it is.
 */
export const MIN_EFFECT_ANSWERS = 10;

/** Always shown with the effect: it is what people said, not what they bought. */
export const EFFECT_LABEL = "Change in stated intent (self-reported), not sales.";

/** One shopper's answers about one design. */
export type EffectAnswer = {
  before: BeforeChoice | null;
  after: AfterChoice | null;
  /** They saw a try-on of this design that passed our checks (status done). */
  passedTryon: boolean;
  /** They paid a deposit for this design. */
  deposited: boolean;
};

export type TryonEffect = {
  /**
   * Shoppers in the comparison: they answered from the sample photo AND saw themselves in a
   * try-on that passed our checks. Anyone who then left without answering again is still here,
   * counted as "no change".
   */
  n: number;
  buyBefore: number;
  buyAfter: number;
  /** No or Maybe from the sample photo, then "I'd buy this" after the try-on. */
  movedUp: number;
  /** Yes from the sample photo, then Maybe or Not for me after the try-on (or left). */
  movedDown: number;
  /** Same answer both times, or left before answering again. */
  unchanged: number;
  /** Of `unchanged`: saw the try-on and left without answering again. */
  left: number;
  /** Answered from the sample photo, but never saw a try-on that passed the checks: not counted. */
  noValidTryon: number;
  /** Of the n: how many paid a deposit. The stronger signal: money, not words. */
  deposited: number;
  enough: boolean;
  summary: string;
  /** The deposits line, shown apart from the stated intent. */
  depositsLine: string;
};

const shoppers = (n: number) => `${n} shopper${n === 1 ? "" : "s"}`;
const pct = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** "Sample vs. you": did seeing themselves in it change what shoppers said they'd do? */
export function tryonEffect(answers: EffectAnswer[]): TryonEffect {
  const rated = answers.filter((a) => a.before);
  const base = rated.filter((a) => a.passedTryon);
  const n = base.length;
  // Leaving without answering again counts as keeping the first answer: no change.
  const afterOf = (a: EffectAnswer) => a.after ?? (a.before === "yes" ? "buy" : a.before === "maybe" ? "maybe" : "no");
  const buyBefore = base.filter((a) => a.before === "yes").length;
  const buyAfter = base.filter((a) => afterOf(a) === "buy").length;
  const movedUp = base.filter((a) => a.before !== "yes" && afterOf(a) === "buy").length;
  const movedDown = base.filter((a) => a.before === "yes" && afterOf(a) !== "buy").length;
  const left = base.filter((a) => !a.after).length;
  const unchanged = n - movedUp - movedDown;
  const noValidTryon = rated.length - n;
  const deposited = base.filter((a) => a.deposited).length;
  const enough = n >= MIN_EFFECT_ANSWERS;

  const leftNote = left ? ` (${left} left before answering again)` : "";
  let summary: string;
  if (n === 0) {
    summary = "No shopper has rated the sample photo and then seen a try-on of themselves yet.";
  } else if (!enough) {
    summary =
      `Too few to judge yet: ${shoppers(n)} rated the sample photo, then saw themselves in it. ` +
      `${movedUp} moved up to “I’d buy this”, ${movedDown} moved down, ${unchanged} didn’t change${leftNote}. ` +
      `Would buy: ${buyBefore} from the sample photo, ${buyAfter} after the try-on.`;
  } else {
    summary =
      `Of ${n} shoppers who rated the sample photo, then saw themselves in it: ${movedUp} moved up to “I’d buy this”, ` +
      `${movedDown} moved down, ${unchanged} didn’t change${leftNote}. ` +
      `Would buy: ${pct(buyBefore, n)} from the sample photo, ${pct(buyAfter, n)} after the try-on.`;
  }
  const depositsLine =
    n === 0 ? "" : `Deposits, the stronger signal: ${deposited} of these ${n} paid one.`;
  return { n, buyBefore, buyAfter, movedUp, movedDown, unchanged, left, noValidTryon, deposited, enough, summary, depositsLine };
}

export type SizeGroupEffect = {
  key: SizeGroupKey;
  label: string;
  n: number;
  movedUp: number;
  movedDown: number;
  unchanged: number;
  left: number;
  buyBefore: number;
  buyAfter: number;
  deposited: number;
  /** n ≥ SIZE_GROUP_MIN_ANSWERS. Below it, nothing but "too few answers" is shown. */
  enough: boolean;
  summary: string;
};

/**
 * "Sample vs. you" split by the shopper's own stated size (never guessed from a photo): raw
 * counts only, and nothing but "too few answers" below SIZE_GROUP_MIN_ANSWERS, so a small group
 * neither looks certain nor points at one person.
 */
export function sizeGroupEffects(answers: (EffectAnswer & { size: string | null })[]): SizeGroupEffect[] {
  return SIZE_GROUPS.map(({ key, label }) => {
    const e = tryonEffect(answers.filter((a) => sizeGroup(a.size) === key));
    const enough = e.n >= SIZE_GROUP_MIN_ANSWERS;
    const leftNote = e.left ? ` (${e.left} left before answering again)` : "";
    const sizes = `sizes ${label.charAt(0).toLowerCase()}${label.slice(1)}`; // "sizes up to 12"
    const summary = enough
      ? `${e.n} shoppers in ${sizes}: ${e.movedUp} moved up to “I’d buy this”, ${e.movedDown} moved down, ` +
        `${e.unchanged} didn’t change${leftNote}. Would buy: ${e.buyBefore} from the sample photo, ${e.buyAfter} after the try-on. ` +
        `Deposits: ${e.deposited} of ${e.n} paid one.`
      : `Too few answers in ${sizes} to show yet (${e.n} of the ${SIZE_GROUP_MIN_ANSWERS} needed).`;
    return {
      key,
      label,
      n: e.n,
      movedUp: e.movedUp,
      movedDown: e.movedDown,
      unchanged: e.unchanged,
      left: e.left,
      buyBefore: e.buyBefore,
      buyAfter: e.buyAfter,
      deposited: e.deposited,
      enough,
      summary,
    };
  });
}

/**
 * wa.me link with the MAKE message pre-filled, or null without a usable number. Nigerian numbers
 * are often written 0803…; wa.me needs the country code (234803…).
 */
export function productionWhatsappLink(phone: string | null, msg: { design: string; brand: string; deposit: string }) {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = `234${digits.slice(1)}`;
  if (digits.length < 10 || /^0+$/.test(digits.replace(/^234/, ""))) return null;
  const text = `Good news! ${msg.design} from ${msg.brand} is going into production. Your deposit of ${msg.deposit} is confirmed. We’ll message you about delivery.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Shown with every cash gap: the designer's costs may have moved since they entered them. */
export const PRICE_RECHECK = "Re-check fabric and production prices before you start.";

/**
 * The cash gap on a MAKE card and the production sheet, from the designer's own numbers only:
 * "15 pieces committed · ₦135,000 collected · ₦294,000 still needed before production".
 * Without "money needed before production", pieces only.
 */
export function cashGap(d: { pieces: number; committedNgn: number; moneyNeededNgn: number | null }) {
  const pieces = `${d.pieces} piece${d.pieces === 1 ? "" : "s"} committed`;
  if (d.moneyNeededNgn == null) return pieces;
  const still = Math.max(0, d.moneyNeededNgn - d.committedNgn);
  return `${pieces} · ${formatNaira(d.committedNgn)} collected · ${formatNaira(still)} still needed before production`;
}
