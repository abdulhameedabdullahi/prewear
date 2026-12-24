// MAKE / CHANGE / DROP: one clear decision per design. Pure, so it is unit-tested and the
// dashboard and the API agree. Every threshold is here, with the reason for its value.

/** Below this many shoppers who tried the design on, any verdict would be a guess. */
export const MIN_TRYONS = 10;

/** CHANGE when maybes outnumber "I'd buy this" by at least this ratio (2 = two maybes per buy). */
export const MAYBE_TO_BUY_RATIO = 2;

/**
 * ...and the maybes are at least this share of the shoppers who tried it on. Without it, 2 maybes
 * and 0 buys out of 30 try-ons would read as "people like it", when nearly everyone said no.
 */
export const MIN_MAYBE_SHARE = 0.25;

/** DROP only once the campaign has closed, or will within this many hours: until then, wait. */
export const CLOSING_WINDOW_HOURS = 24;

/** DROP when deposits are under this share of the design's threshold (0.3 of 10 = under 3)... */
export const DROP_MAX_DEPOSIT_SHARE = 0.3;

/** ...and under this share of the shoppers who tried it on said "I'd buy this". */
export const DROP_MAX_BUY_SHARE = 0.2;

export type VerdictKind = "make" | "change" | "drop" | "keep" | "not_enough";

export type Verdict = {
  kind: VerdictKind;
  label: string;
  /** One line, with the actual numbers. */
  reason: string;
  tone: "success" | "warning" | "error" | "neutral";
};

export type VerdictInput = {
  threshold: number;
  tryons: number;
  buy: number;
  maybe: number;
  deposits: number;
  topSize: string | null;
  topColour: string | null;
};

export type CampaignTiming = { status: "draft" | "live" | "closed"; closesAt: string | Date };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

const LABELS: Record<VerdictKind, [string, Verdict["tone"]]> = {
  make: ["Make", "success"],
  change: ["Change", "warning"],
  drop: ["Drop", "error"],
  keep: ["Keep collecting", "neutral"],
  not_enough: ["Not enough data yet", "neutral"],
};
const verdict = (kind: VerdictKind, reason: string): Verdict => ({ kind, label: LABELS[kind][0], tone: LABELS[kind][1], reason });

/** "Mostly M in Emerald." when the deposits so far agree on a size or colour. */
function mostly(d: VerdictInput, lead: string) {
  const parts = [d.topSize, d.topColour && `in ${d.topColour}`].filter(Boolean).join(" ");
  return parts ? ` ${lead} ${parts}.` : "";
}

export function isClosing(c: CampaignTiming, now: Date) {
  if (c.status === "closed") return true;
  return new Date(c.closesAt).getTime() - now.getTime() <= CLOSING_WINDOW_HOURS * 3_600_000;
}

/**
 * The checks run in this order. MAKE comes first: deposits are paid money and the threshold is the
 * designer's own rule, so a design that reached it is made even if fewer than MIN_TRYONS shoppers
 * tried it on (a threshold of 8 can be met by 8 shoppers).
 */
export function verdictFor(d: VerdictInput, campaign: CampaignTiming, now = new Date()): Verdict {
  if (d.deposits >= d.threshold) {
    return verdict(
      "make",
      `${plural(d.deposits, "deposit")}, reaching your threshold of ${d.threshold}.${mostly(d, "Mostly")}`,
    );
  }

  if (d.tryons < MIN_TRYONS) {
    return verdict(
      "not_enough",
      `${d.tryons} of the ${MIN_TRYONS} shoppers needed have tried it on, with ${plural(d.deposits, "deposit")}. Share the link to get more try-ons.`,
    );
  }

  const interested = d.buy + d.maybe;
  const maybeHeavy = d.maybe > 0 && d.maybe >= MAYBE_TO_BUY_RATIO * d.buy && d.maybe >= MIN_MAYBE_SHARE * d.tryons;
  if (maybeHeavy) {
    return verdict(
      "change",
      `${plural(d.maybe, "maybe")} but only ${plural(d.deposits, "deposit")}. People like it but aren’t sure. Try another colour, price or length.${mostly(d, "Those who reserved chose mostly")}`,
    );
  }
  if (interested >= d.threshold) {
    return verdict(
      "change",
      `${d.buy} would buy and ${d.maybe} maybe, more than your threshold of ${d.threshold}, but only ${plural(d.deposits, "deposit")}. People want it but aren’t paying: try a lower price or another colour.${mostly(d, "Those who reserved chose mostly")}`,
    );
  }

  if (
    isClosing(campaign, now) &&
    d.deposits < DROP_MAX_DEPOSIT_SHARE * d.threshold &&
    d.buy < DROP_MAX_BUY_SHARE * d.tryons
  ) {
    const facts = `${d.deposits} of ${d.threshold} deposits, and only ${d.buy} of ${d.tryons} shoppers (${percent(d.buy, d.tryons)}) would buy.`;
    if (campaign.status === "closed") return verdict("drop", `The campaign closed with ${facts}`);
    if (now.getTime() >= new Date(campaign.closesAt).getTime()) return verdict("drop", `At closing it has ${facts}`);
    return verdict("drop", `The campaign closes within a day with ${facts}`);
  }

  const need = d.threshold - d.deposits;
  return verdict("keep", `${d.deposits} of ${d.threshold} deposits: ${need} more needed to make it.`);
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
  if (parts.length) return parts.join(" ");
  if (!open.length) return designs.length ? "Every design has a decision." : "No designs yet.";
  if (open.some((d) => d.verdict.kind === "keep")) return "Keep collecting: no design has a clear verdict yet.";
  return "Not enough data yet: share the link to get more try-ons.";
}
