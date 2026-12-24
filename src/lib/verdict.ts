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

/** The colour rule needs at least this many "I'd buy this" answers that name a colourway. */
export const MIN_BUYERS_FOR_COLOUR = 5;

/** ...and at least this share of them must prefer one colour other than the sampled one. */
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
  /** From colourAdvice: buyers prefer a colour other than the sample's. Optional. */
  colourNote?: string | null;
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

/**
 * "9 of 14 who'd buy prefer Emerald, but you sampled it in Mustard. Consider making it in
 * Emerald." From the colourway each shopper chose in their reaction (in the colour preview).
 * null when too few named a colour, no colour has COLOUR_PREFERENCE_SHARE of them, or the
 * favourite is the sampled colour.
 */
export function colourAdvice(buyerColours: (string | null)[], sampleColour: string | null): string | null {
  const named = buyerColours.filter((c): c is string => !!c);
  if (!sampleColour || named.length < MIN_BUYERS_FOR_COLOUR) return null;
  const counts = new Map<string, number>();
  for (const c of named) counts.set(c.toLowerCase(), (counts.get(c.toLowerCase()) ?? 0) + 1);
  const [topKey, top] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topKey === sampleColour.toLowerCase() || top < COLOUR_PREFERENCE_SHARE * named.length) return null;
  const name = named.find((c) => c.toLowerCase() === topKey)!;
  return `${top} of ${named.length} who’d buy prefer ${name}, but you sampled it in ${sampleColour}. Consider making it in ${name}.`;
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
    return verdict("make", `${plural(d.pieces, "piece")} reserved, reaching ${targetText(d)}.${mostly(d, "Mostly")}`);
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
      `${plural(d.pieces, "piece")} reserved of ${targetText(d)}. At this pace it reaches about ${Math.floor(projected)} by closing. Consider changing it or dropping it.`,
    );
  }
  return verdict("keep", `${plural(d.pieces, "piece")} reserved of ${targetText(d)}: ${target - d.pieces} more needed to make it.`);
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
