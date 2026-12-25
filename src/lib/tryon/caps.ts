/**
 * Every try-on limit in one place. Pure (no app imports), so the tests read the same numbers.
 * A try-on counts once it is queued or running, or once Clothsy charged for it; one our checks
 * hid ("suspect") still counts towards the campaign, the IP and the credit limits, but not the
 * shopper's own caps: a bad result isn't their fault.
 */

/** Try-ons of one design by one shopper: a second photo is fine, a tenth isn't. */
export const PER_SHOPPER_PER_DESIGN = 2;
/**
 * Try-ons by one shopper across a campaign. (A shopper session belongs to one campaign.) One tap
 * tries on every design shown, so keep this at least the number of designs in a campaign (the
 * demo has 10), or the designs past it are refused on the first tap.
 */
export const PER_SHOPPER_PER_CAMPAIGN = 10;
/**
 * Try-ons from one IP address in any hour, whoever the shopper. Stops one phone clearing its
 * cookies to start over. Shared Wi-Fi (an event venue, an office) shares this limit too: raise
 * it for an event. Judge mode doesn't lift it.
 */
export const PER_IP_PER_HOUR = 15;
export const IP_WINDOW_MS = 3_600_000;

/** Credits used (ledger) at which shoppers and the admin see "Demo credits running low". */
export const CREDITS_LOW_AT = 80;

/**
 * Same shopper, a near-identical photo (dHash distance at or below this, 0–64): reuse the
 * earlier try-on instead of paying again. Re-encodes and small crops of one photo land within
 * 6 (see THRESHOLDS.sameImageDistance in checks.ts); a new pose or outfit lands far beyond.
 * Only ever matched within one shopper's own photos: never another person's result.
 */
export const PHOTO_CACHE_MAX_DISTANCE = 6;
/**
 * A dHash with fewer set bits than this says little about the picture: a photo with little
 * large-scale structure (fine pattern, plain wall, even light) shrinks to a flat 9×8 thumbnail
 * and hashes to nearly all zeros, so any two such photos would "match". Those photos never use
 * the near-duplicate cache (the exact-bytes cache still applies).
 */
export const PHOTO_CACHE_MIN_HASH_BITS = 8;

/** Can this hash take part in the near-duplicate cache? */
export const informativeHash = (hex: string) => hexDistance(hex, "0000000000000000") >= PHOTO_CACHE_MIN_HASH_BITS;

/** Bits that differ between two 64-bit dHashes written as 16 hex digits. */
export function hexDistance(a: string, b: string) {
  return (BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2).replace(/0/g, "").length;
}

/** Waiting in our queue or running at Clothsy: will cost a credit unless it fails. */
export const IN_FLIGHT_STATUSES = ["queued", "pending"] as const;

/** One of a shopper's try-ons, front or back, with the ledger reasons charged for it. */
export type SpendRow = { design_id: string; side: "front" | "back"; status: string; charged: string[] };

/**
 * Try-ons that count towards a shopper's own caps: in flight now, or charged as a success. A
 * back view is a real try-on and counts exactly like a front one. Failed ones were refunded and
 * suspect ones weren't the shopper's fault, so neither counts; mock ones are never charged.
 * Charges stay counted after a photo is deleted, so replacing a photo can't reset the caps.
 */
export function shopperSpend(rows: SpendRow[], designId?: string) {
  return rows.filter(
    (r) =>
      (!designId || r.design_id === designId) &&
      ((IN_FLIGHT_STATUSES as readonly string[]).includes(r.status) || r.charged.includes("tryon.success")),
  ).length;
}

export type CapCode = "SHOPPER_DESIGN_CAP" | "SHOPPER_CAP" | "IP_CAP" | "CAMPAIGN_CAP" | "CREDIT_STOP";

/** Which limit stops the next try-on, most specific first, or null when it may start. */
export function capRefusal(spent: {
  perDesign: number;
  perShopper: number;
  perIp: number;
  perCampaign: number;
  campaignCap: number;
  creditsStopped: boolean;
}): CapCode | null {
  if (spent.perDesign >= PER_SHOPPER_PER_DESIGN) return "SHOPPER_DESIGN_CAP";
  if (spent.perShopper >= PER_SHOPPER_PER_CAMPAIGN) return "SHOPPER_CAP";
  if (spent.perIp >= PER_IP_PER_HOUR) return "IP_CAP";
  if (spent.perCampaign >= spent.campaignCap) return "CAMPAIGN_CAP";
  if (spent.creditsStopped) return "CREDIT_STOP";
  return null;
}

export const CAP_MESSAGES = {
  SHOPPER_DESIGN_CAP: `You’ve tried this design on ${PER_SHOPPER_PER_DESIGN} times, the most we allow. You can still react and reserve it.`,
  SHOPPER_CAP: `You’ve used all ${PER_SHOPPER_PER_CAMPAIGN} of your try-ons for this campaign. You can still react and reserve.`,
  IP_CAP: "Lots of try-ons have come from this network in the last hour. Please try again later.",
  CAMPAIGN_CAP: "This campaign has used all its try-ons. You can still react and reserve.",
  CREDIT_STOP:
    "The demo’s try-on credits have run out, so new try-ons are paused. You can still see every design, answer, and reserve one.",
  CREDITS_LOW: "Demo credits running low: try-ons may pause soon.",
} as const;
