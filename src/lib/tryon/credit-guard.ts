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
 * Try-ons that cost (or will cost) credits: in flight now, or charged in the ledger. Deleting a
 * photo marks its try-ons failed, but the credits stay spent, so counting "not failed" would let a
 * shopper reset the caps by replacing their photo. Mock try-ons are never charged.
 */
async function spentOrRunning(scope: { shopperId: string } | { campaignId: string }) {
  const db = adminClient();
  const [running, charged] =
    "shopperId" in scope
      ? await Promise.all([
          db
            .from("tryons")
            .select("id, photos!inner(shopper_id)", { count: "exact", head: true })
            .eq("photos.shopper_id", scope.shopperId)
            .eq("status", "pending"),
          // A suspect result (our checks rejected it) was charged, but not to the shopper's cap.
          db
            .from("credit_ledger")
            .select("id, tryons!inner(photos!inner(shopper_id))", { count: "exact", head: true })
            .eq("tryons.photos.shopper_id", scope.shopperId)
            .eq("reason", "tryon.success"),
        ])
      : await Promise.all([
          db
            .from("tryons")
            .select("id, designs!inner(campaign_id)", { count: "exact", head: true })
            .eq("designs.campaign_id", scope.campaignId)
            .eq("status", "pending"),
          db
            .from("credit_ledger")
            .select("id, tryons!inner(designs!inner(campaign_id))", { count: "exact", head: true })
            .eq("tryons.designs.campaign_id", scope.campaignId),
        ]);
  if (running.error) throw running.error;
  if (charged.error) throw charged.error;
  return (running.count ?? 0) + (charged.count ?? 0);
}

/**
 * F11: per-shopper cap, per-campaign cap, global hard stop.
 * In-flight try-ons count against every limit so parallel starts cannot overshoot them.
 */
export async function assertCanSpend(opts: { shopperId: string; campaignId: string; campaignCap: number }) {
  const e = env();

  if ((await spentOrRunning({ shopperId: opts.shopperId })) >= e.TRYONS_PER_SHOPPER) {
    throw new HttpError(429, `You've reached the limit of ${e.TRYONS_PER_SHOPPER} try-ons.`, "SHOPPER_CAP");
  }
  if ((await spentOrRunning({ campaignId: opts.campaignId })) >= opts.campaignCap) {
    throw new HttpError(429, "This campaign has used all its try-ons. You can still react and pre-order.", "CAMPAIGN_CAP");
  }

  const [used, pending] = await Promise.all([creditsUsed(), pendingCount()]);
  if (used + pending >= e.CREDIT_HARD_STOP) {
    throw new HttpError(503, "Live try-ons are paused. Explore the demo campaign instead.", "CREDIT_STOP");
  }
}
