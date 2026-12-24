// MAKE / CHANGE / DROP, rules v2: one clear decision per design, from the designer's own
// production numbers. Pure, so it is unit-tested and the dashboard and the API agree. Every
// threshold is here, with the reason for its value.
//
//   target = max(minimum order, break-even), in pieces
//   n = shoppers with a valid try-on, d = pieces with paid, unrefunded deposits,
//   b = "I'd buy this", m = "Maybe"
//
// Precedence: MAKE > DROP (only after close) > CHANGE > TARGET AT RISK > KEEP COLLECTING.

/** CHANGE needs at least this many valid try-ons: fewer reactions can't say what to change. */
export const MIN_TRYONS_FOR_CHANGE = 8;

/** Below this many valid try-ons the reaction statistics show "Not enough data" (deposits still show). */
export const MIN_TRYONS_FOR_STATS = 10;

/** CHANGE when maybes outnumber buys by at least this ratio (2 = two maybes per buy). */
export const MAYBE_TO_BUY_RATIO = 2;

/** After close, a clear DROP: deposits under this share of the target (0.3 × 20 = under 6 pieces)... */
export const DROP_MAX_DEPOSIT_SHARE = 0.3;

/** ...from at least this many valid try-ons, so it isn't just a quiet campaign... */
export const DROP_MIN_TRYONS = 15;

/** ...and under this share of them said "I'd buy this". */
export const DROP_MAX_BUY_SHARE = 0.2;

/**
 * "Target at risk" is judged on the deposit pace only after the campaign has been live this many
 * days: on day one, zero deposits says nothing about the pace.
 */
export const PACE_MIN_DAYS = 2;

/**
 * Colour rules use "This is the colour I'd buy" from interested shoppers (said "I'd buy this" or
 * "Maybe"). A colour the design isn't offered in yet triggers CHANGE when at least this many
 * interested shoppers chose it...
 */
export const MIN_SHOPPERS_FOR_NEW_COLOUR = 5;

/** ...and they are at least this share of all interested shoppers (0.3: 5 of 15, 7 of 20). */
export const NEW_COLOUR_SHARE = 0.3;

/** Offered colours: at least this many interested shoppers must have picked a colour... */
export const MIN_BUYERS_FOR_COLOUR = 5;

/**
 * ...and one colour must have at least this share of those picks. If it isn't the sampled colour
 * (the first colourway), that's a CHANGE; if it is, the verdict says to make most of them in it.
 */
export const COLOUR_PREFERENCE_SHARE = 0.5;

export type VerdictKind = "make" | "change" | "drop" | "at_risk" | "keep";

export type Verdict = {
  kind: VerdictKind;
  label: string;
  /** One line, with the actual numbers. */
  reason: string;
  tone: "success" | "warning" | "error" | "neutral";
  /** CHANGE while the campaign is still open: it may still change. */
  provisional: boolean;
};

export type VerdictInput = {
  minOrder: number;
  breakEven: number;
  /** n: shoppers with a valid (checked) try-on. */
  tryons: number;
  buy: number;
  maybe: number;
  /** d: pieces with paid, unrefunded deposits. */
  pieces: number;
  topSize: string | null;
  topColour: string | null;
  /** From colourAdvice: a colour to add or to switch to. Can make the verdict CHANGE. */
  colourNote?: string | null;
  /** From colourAdvice: which offered colour to make most of. Added to MAKE, TARGET AT RISK and KEEP COLLECTING. */
  produceNote?: string | null;
};

export type CampaignTiming = {
  status: "draft" | "live" | "closed";
  closesAt: string | Date;
  /** When it went live; the deposit pace is measured from here. */
  startedAt: string | Date | null;
};

const DAY = 86_400_000;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

const LABELS: Record<VerdictKind, [string, Verdict["tone"]]> = {
  make: ["Make", "success"],
  change: ["Change", "warning"],
  drop: ["Drop", "error"],
  at_risk: ["Target at risk", "warning"],
  keep: ["Keep collecting", "neutral"],
};
const verdict = (kind: VerdictKind, reason: string, provisional = false): Verdict => ({
  kind,
  label: provisional ? `${LABELS[kind][0]} (provisional)` : LABELS[kind][0],
  tone: LABELS[kind][1],
  reason,
  provisional,
});

export const targetOf = (d: Pick<VerdictInput, "minOrder" | "breakEven">) => Math.max(d.minOrder, d.breakEven);

/** "your target of 20 (minimum order 20, break-even 12)" */
function targetText(d: VerdictInput) {
  const t = targetOf(d);
  return d.minOrder === d.breakEven
    ? `your target of ${t}`
    : `your target of ${t} (minimum order ${d.minOrder}, break-even ${d.breakEven})`;
}

const colourTail = (d: VerdictInput) => (d.colourNote ? ` ${d.colourNote}` : "");
const produceTail = (d: VerdictInput) => (d.produceNote ? ` ${d.produceNote}` : "");

function mostly(d: VerdictInput, lead: string) {
  const parts = [d.topSize, d.topColour && `in ${d.topColour}`].filter(Boolean).join(" ");
  return parts ? ` ${lead} ${parts}.` : "";
}

/** Strong interest without the deposits: buy + maybe reach the target, or maybes outnumber buys 2:1. */
function interestReason(d: VerdictInput, target: number): string | null {
  // m ≥ 2b holds trivially at m = b = 0, which is no interest at all, so it needs a maybe.
  if (d.maybe > 0 && d.maybe >= MAYBE_TO_BUY_RATIO * d.buy) {
    return `${plural(d.maybe, "maybe")} against ${d.buy} “I’d buy this”, and ${plural(d.pieces, "piece")} reserved. People like it but aren’t sure. Try another colour, price or length.`;
  }
  if (d.buy + d.maybe >= target) {
    return `${d.buy} would buy and ${d.maybe} maybe, enough for ${targetText(d)}, but only ${plural(d.pieces, "piece")} reserved. People want it but aren’t paying: try a lower price or another colour.`;
  }
  return null;
}

export type ColourTally = { name: string; offered: boolean; shoppers: number };
export type ColourAdvice = { change: string | null; produce: string | null };

/**
 * What interested shoppers' colour choices say (lib/palette.ts wantedColours makes the tally:
 * suggested colours already grouped under a reference name). In order:
 *  1. A colour not offered yet, chosen by MIN_SHOPPERS_FOR_NEW_COLOUR and NEW_COLOUR_SHARE of
 *     interested shoppers: "7 of 15 interested shoppers want it in wine, which you don't offer
 *     yet. Consider adding wine." (CHANGE)
 *  2. An offered colour with COLOUR_PREFERENCE_SHARE of the picks, not the sampled one: "6 of 8
 *     interested shoppers who picked a colour prefer Navy, but you sampled it in Forest green.
 *     Consider making it in Navy." (CHANGE)
 *  3. The same, when it is the sampled colour: "Make most of them in Emerald: 7 of 10 who picked
 *     a colour chose it." (a note, not a CHANGE)
 */
export function colourAdvice(tally: ColourTally[], interested: number, sampleColour: string | null): ColourAdvice {
  const byCount = [...tally].sort((a, b) => b.shoppers - a.shoppers);
  const fresh = byCount.find((c) => !c.offered);
  if (fresh && fresh.shoppers >= MIN_SHOPPERS_FOR_NEW_COLOUR && fresh.shoppers >= NEW_COLOUR_SHARE * interested) {
    const name = fresh.name.toLowerCase();
    return {
      change: `${fresh.shoppers} of ${interested} interested shoppers want it in ${name}, which you don’t offer yet. Consider adding ${name}.`,
      produce: null,
    };
  }
  const offered = byCount.filter((c) => c.offered);
  const picks = offered.reduce((n, c) => n + c.shoppers, 0);
  const top = offered[0];
  if (!top || picks < MIN_BUYERS_FOR_COLOUR || top.shoppers < COLOUR_PREFERENCE_SHARE * picks) return { change: null, produce: null };
  if (sampleColour && top.name.toLowerCase() !== sampleColour.toLowerCase()) {
    return {
      change: `${top.shoppers} of ${picks} interested shoppers who picked a colour prefer ${top.name}, but you sampled it in ${sampleColour}. Consider making it in ${top.name}.`,
      produce: null,
    };
  }
  return { change: null, produce: `Make most of them in ${top.name}: ${top.shoppers} of ${picks} who picked a colour chose it.` };
}

/** Projected pieces at close if deposits keep coming at the pace so far; null if too early to say. */
export function projectedPieces(pieces: number, campaign: CampaignTiming, now: Date) {
  if (!campaign.startedAt) return null;
  const elapsed = (now.getTime() - new Date(campaign.startedAt).getTime()) / DAY;
  if (elapsed < PACE_MIN_DAYS) return null;
  const remaining = Math.max(0, (new Date(campaign.closesAt).getTime() - now.getTime()) / DAY);
  return pieces + (pieces / elapsed) * remaining;
}

export const isClosed = (c: CampaignTiming, now: Date) =>
  c.status === "closed" || now.getTime() >= new Date(c.closesAt).getTime();

export function verdictFor(d: VerdictInput, campaign: CampaignTiming, now = new Date()): Verdict {
  const target = targetOf(d);

  // Deposits always count, whatever n is: the target is the designer's own production number.
  if (d.pieces >= target) {
    return verdict("make", `${plural(d.pieces, "piece")} reserved, reaching ${targetText(d)}.${mostly(d, "Mostly")}${produceTail(d)}`);
  }

  if (isClosed(campaign, now)) {
    const share = d.tryons ? ` (${percent(d.buy, d.tryons)})` : "";
    if (d.pieces < DROP_MAX_DEPOSIT_SHARE * target && d.tryons >= DROP_MIN_TRYONS && d.buy < DROP_MAX_BUY_SHARE * d.tryons) {
      return verdict(
        "drop",
        `Closed with ${plural(d.pieces, "piece")} reserved of ${targetText(d)}, and only ${d.buy} of ${d.tryons} shoppers${share} would buy.`,
      );
    }
    const interest = d.tryons >= MIN_TRYONS_FOR_CHANGE ? interestReason(d, target) : null;
    if (interest) return verdict("change", `Closed short of ${targetText(d)}. ${interest}${mostly(d, "Those who reserved chose mostly")}${colourTail(d)}`);
    if (d.colourNote && d.tryons >= MIN_TRYONS_FOR_CHANGE) return verdict("change", `Closed short of ${targetText(d)}. ${d.colourNote}`);
    return verdict("drop", `Closed without reaching ${targetText(d)}: ${plural(d.pieces, "piece")} reserved.`);
  }

  const interest = d.tryons >= MIN_TRYONS_FOR_CHANGE ? interestReason(d, target) : null;
  if (interest) return verdict("change", `${interest}${mostly(d, "Those who reserved chose mostly")}${colourTail(d)}`, true);
  // Buyers want it in another colour than the one sampled: change the colour.
  if (d.colourNote && d.tryons >= MIN_TRYONS_FOR_CHANGE) {
    return verdict("change", `${plural(d.pieces, "piece")} reserved of ${targetText(d)}. ${d.colourNote}`, true);
  }

  const projected = projectedPieces(d.pieces, campaign, now);
  if (projected !== null && projected < target) {
    return verdict(
      "at_risk",
      `${plural(d.pieces, "piece")} reserved of ${targetText(d)}. At this pace it reaches about ${Math.floor(projected)} by closing. Consider changing it or dropping it.${produceTail(d)}`,
    );
  }
  return verdict("keep", `${plural(d.pieces, "piece")} reserved of ${targetText(d)}: ${target - d.pieces} more needed to make it.${produceTail(d)}`);
}

const list = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** The RecommendationCard headline, e.g. "Make Design B. Change Design A. Drop Design D." */
export function verdictHeadline(designs: { title: string; status?: string; verdict: Verdict }[]) {
  const open = designs.filter((d) => d.status !== "cancelled" && d.status !== "producing");
  const named = (kind: VerdictKind) => open.filter((d) => d.verdict.kind === kind).map((d) => d.title);
  const parts = (
    [
      ["Make", named("make")],
      ["Change", named("change")],
      ["Drop", named("drop")],
    ] as const
  )
    .filter(([, names]) => names.length)
    .map(([verb, names]) => `${verb} ${list(names)}.`);
  const risk = named("at_risk");
  if (risk.length) parts.push(`${list(risk)}: target at risk.`);
  if (parts.length) return parts.join(" ");
  if (!open.length) return designs.length ? "Every design has a decision." : "No designs yet.";
  return "Keep collecting: no design has a clear verdict yet.";
}
