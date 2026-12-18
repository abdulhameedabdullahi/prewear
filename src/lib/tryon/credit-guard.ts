import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { HttpError } from "@/lib/http";

export async function creditsUsed() {
  const { data } = await adminClient().from("credit_usage").select("used").single<{ used: number }>();
  return data?.used ?? 0;
}

async function pendingCount() {
  const { count } = await adminClient().from("tryons").select("id", { count: "exact", head: true }).eq("status", "pending");
  return count ?? 0;
}

/**
 * F11: per-shopper cap, per-campaign cap, global hard stop.
 * In-flight try-ons count against the global stop so parallel starts cannot overshoot it.
 */
export async function assertCanSpend(opts: { shopperId: string; campaignId: string; campaignCap: number }) {
  const db = adminClient();
  const e = env();

  const { count: shopperCount } = await db
    .from("tryons")
    .select("id, photos!inner(shopper_id)", { count: "exact", head: true })
    .eq("photos.shopper_id", opts.shopperId)
    .neq("status", "failed");
  if ((shopperCount ?? 0) >= e.TRYONS_PER_SHOPPER) {
    throw new HttpError(429, `You've reached the limit of ${e.TRYONS_PER_SHOPPER} try-ons.`, "SHOPPER_CAP");
  }

  const { count: campaignCount } = await db
    .from("tryons")
    .select("id, designs!inner(campaign_id)", { count: "exact", head: true })
    .eq("designs.campaign_id", opts.campaignId)
    .neq("status", "failed");
  if ((campaignCount ?? 0) >= opts.campaignCap) {
    throw new HttpError(429, "This campaign has used all its try-ons. You can still react and pre-order.", "CAMPAIGN_CAP");
  }

  const [used, pending] = await Promise.all([creditsUsed(), pendingCount()]);
  if (used + pending >= e.CREDIT_HARD_STOP) {
    throw new HttpError(503, "Live try-ons are paused. Explore the demo campaign instead.", "CREDIT_STOP");
  }
}
