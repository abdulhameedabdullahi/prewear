// Pure report logic: no database, no server-only imports, so it is unit-tested and shared with
// the dashboard. The data comes from report-data.ts.
import type { Verdict } from "./verdict.ts";

export type BeforeChoice = "yes" | "maybe" | "no";
export type AfterChoice = "buy" | "maybe" | "no";
export type DesignStatus = "active" | "producing" | "cancelled";

export type DesignStats = {
  id: string;
  title: string;
  status: DesignStatus;
  priceNgn: number;
  threshold: number;
  /** Distinct shoppers with a finished try-on of this design. */
  tryons: number;
  buy: number;
  maybe: number;
  no: number;
  deposits: number;
  committedNgn: number;
  topSize: string | null;
  topColour: string | null;
  customCount: number;
  score: number;
  effect: TryonEffect;
  verdict: Verdict;
};

export type Report = {
  linkOpens: number;
  shoppers: number;
  designs: DesignStats[];
  recommendation: string;
  /** Every number on a demo campaign comes from seeded sample shoppers. */
  sample: boolean;
  /**
   * When the verdicts are judged as of, if not now. The demo campaign stays open for visitors, so
   * its verdicts are shown as they'd stand on its closing day, when DROP applies (and it says so).
   */
  verdictsAsOf: string | null;
  campaign: { title: string; brand: string; status: "draft" | "live" | "closed"; closesAt: string };
};

/** Below this many shoppers with both answers, the try-on effect shows raw counts only. */
export const MIN_EFFECT_ANSWERS = 5;

export type TryonEffect = {
  /** Shoppers who answered both before (sample photo) and after (their try-on). */
  n: number;
  buyBefore: number;
  buyAfter: number;
  /** No or Maybe from the sample photo, then "I'd buy this" after the try-on. */
  movedUp: number;
  /** Yes from the sample photo, then Maybe or Not for me after the try-on. */
  movedDown: number;
  enough: boolean;
  summary: string;
};

const shoppers = (n: number) => `${n} shopper${n === 1 ? "" : "s"}`;
const pct = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** "Sample vs. you": did seeing themselves in it change shoppers' minds? */
export function tryonEffect(answers: { before: BeforeChoice | null; after: AfterChoice | null }[]): TryonEffect {
  const both = answers.filter((a) => a.before && a.after);
  const n = both.length;
  const buyBefore = both.filter((a) => a.before === "yes").length;
  const buyAfter = both.filter((a) => a.after === "buy").length;
  const movedUp = both.filter((a) => a.before !== "yes" && a.after === "buy").length;
  const movedDown = both.filter((a) => a.before === "yes" && a.after !== "buy").length;
  const enough = n >= MIN_EFFECT_ANSWERS;

  let summary: string;
  if (n === 0) {
    summary = "No shopper has answered both before and after the try-on yet.";
  } else if (!enough) {
    summary =
      `Too few answers to judge yet: ${shoppers(n)} answered both. ` +
      `Would buy: ${buyBefore} from the sample photo, ${buyAfter} after the try-on. ` +
      `${movedUp} moved up, ${movedDown} moved down.`;
  } else {
    summary =
      `After seeing themselves in it, ${movedUp} of ${n} shoppers moved up to “I’d buy this”; ${movedDown} moved down. ` +
      `Would buy: ${pct(buyBefore, n)} from the sample photo, ${pct(buyAfter, n)} after the try-on.`;
  }
  return { n, buyBefore, buyAfter, movedUp, movedDown, enough, summary };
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
