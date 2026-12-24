import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { HttpError } from "@/lib/http";
import {
  CAP_MESSAGES,
  CREDITS_LOW_AT,
  IP_WINDOW_MS,
  PER_IP_PER_HOUR,
  PER_SHOPPER_PER_CAMPAIGN,
  PER_SHOPPER_PER_DESIGN,
} from "@/lib/tryon/caps";

/** Waiting in our queue or running at Clothsy: will cost a credit unless it fails. */
const IN_FLIGHT = ["queued", "pending"];

export async function creditsUsed() {
  const { data } = await adminClient().from("credit_usage").select("used").single<{ used: number }>();
  return data?.used ?? 0;
}

async function inFlightCount() {
  const { count } = await adminClient().from("tryons").select("id", { count: "exact", head: true }).in("status", IN_FLIGHT);
  return count ?? 0;
}

/** Credits used, the warning level, and whether new try-ons are stopped. */
export async function creditStatus() {
  const [used, running] = await Promise.all([creditsUsed(), inFlightCount()]);
  const stop = env().CREDIT_HARD_STOP;
  return { used, running, stop, low: used >= CREDITS_LOW_AT, stopped: used + running >= stop };
}

const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
  const { count: n, error } = await q;
  if (error) throw error;
  return n ?? 0;
};

/**
 * Try-ons that cost (or will cost) credits: in flight now, or charged in the ledger. Deleting a
 * photo marks its try-ons failed, but the credits stay spent, so counting "not failed" would let a
 * shopper reset the caps by replacing their photo. Mock try-ons are never charged. For a
 * shopper, a suspect result (charged, but our checks hid it) doesn't count.
 */
async function shopperSpent(shopperId: string, designId?: string) {
  const db = adminClient();
  let running = db
    .from("tryons")
    .select("id, photos!inner(shopper_id)", { count: "exact", head: true })
    .eq("photos.shopper_id", shopperId)
    .in("status", IN_FLIGHT);
  let charged = db
    .from("credit_ledger")
    .select("id, tryons!inner(design_id, photos!inner(shopper_id))", { count: "exact", head: true })
    .eq("tryons.photos.shopper_id", shopperId)
    .eq("reason", "tryon.success");
  if (designId) {
    running = running.eq("design_id", designId);
    charged = charged.eq("tryons.design_id", designId);
  }
  const [a, b] = await Promise.all([count(running), count(charged)]);
  return a + b;
}

async function campaignSpent(campaignId: string) {
  const db = adminClient();
  const [a, b] = await Promise.all([
    count(
      db
        .from("tryons")
        .select("id, designs!inner(campaign_id)", { count: "exact", head: true })
        .eq("designs.campaign_id", campaignId)
        .in("status", IN_FLIGHT),
    ),
    count(
      db
        .from("credit_ledger")
        .select("id, tryons!inner(designs!inner(campaign_id))", { count: "exact", head: true })
        .eq("tryons.designs.campaign_id", campaignId),
    ),
  ]);
  return a + b;
}

/** Real try-ons started from this IP in the last hour that didn't fail (failed ones are refunded). */
async function ipSpent(ipHash: string) {
  const since = new Date(Date.now() - IP_WINDOW_MS).toISOString();
  return count(
    adminClient()
      .from("tryons")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("created_at", since)
      .neq("status", "failed"),
  );
}

/**
 * Every limit before a try-on is queued (lib/tryon/caps.ts). In-flight try-ons count against
 * each one, so parallel starts can't overshoot. Judge mode lifts the shopper's own two caps; the
 * IP, campaign and credit limits always apply.
 */
export async function assertCanSpend(opts: {
  shopperId: string;
  campaignId: string;
  campaignCap: number;
  designId: string;
  ipHash: string | null;
  judge: boolean;
}) {
  // Every count at once (each is a round trip to the database); then checked in order, so the
  // shopper hears about the most specific limit first.
  const [perDesign, perShopper, perIp, perCampaign, credits] = await Promise.all([
    opts.judge ? 0 : shopperSpent(opts.shopperId, opts.designId),
    opts.judge ? 0 : shopperSpent(opts.shopperId),
    opts.ipHash ? ipSpent(opts.ipHash) : 0,
    campaignSpent(opts.campaignId),
    creditStatus(),
  ]);
  if (perDesign >= PER_SHOPPER_PER_DESIGN) throw new HttpError(429, CAP_MESSAGES.SHOPPER_DESIGN_CAP, "SHOPPER_DESIGN_CAP");
  if (perShopper >= PER_SHOPPER_PER_CAMPAIGN) throw new HttpError(429, CAP_MESSAGES.SHOPPER_CAP, "SHOPPER_CAP");
  if (perIp >= PER_IP_PER_HOUR) throw new HttpError(429, CAP_MESSAGES.IP_CAP, "IP_CAP");
  if (perCampaign >= opts.campaignCap) throw new HttpError(429, CAP_MESSAGES.CAMPAIGN_CAP, "CAMPAIGN_CAP");
  if (credits.stopped) {
    throw new HttpError(503, CAP_MESSAGES.CREDIT_STOP, "CREDIT_STOP");
  }
}
