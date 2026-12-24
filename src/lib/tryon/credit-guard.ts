import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { HttpError } from "@/lib/http";
import {
  CAP_MESSAGES,
  CREDITS_LOW_AT,
  IN_FLIGHT_STATUSES,
  IP_WINDOW_MS,
  capRefusal,
  shopperSpend,
  type SpendRow,
} from "@/lib/tryon/caps";

const IN_FLIGHT = [...IN_FLIGHT_STATUSES];

export async function creditsUsed() {
  const { data } = await adminClient().from("credit_usage").select("used").single<{ used: number }>();
  return data?.used ?? 0;
}

/** Credits charged for back views (each a real try-on), for the admin page. */
export async function backViewCredits() {
  const { count: n } = await adminClient()
    .from("credit_ledger")
    .select("id, tryons!inner(side)", { count: "exact", head: true })
    .eq("tryons.side", "back");
  return n ?? 0;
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
 * A shopper's try-ons, front and back, with what the ledger charged for each: counted by
 * shopperSpend (lib/tryon/caps.ts), where the rules are tested.
 */
async function shopperRows(shopperId: string): Promise<SpendRow[]> {
  const { data, error } = await adminClient()
    .from("tryons")
    .select("design_id, side, status, credit_ledger(reason), photos!inner(shopper_id)")
    .eq("photos.shopper_id", shopperId);
  if (error) throw error;
  type Row = { design_id: string; side: "front" | "back"; status: string; credit_ledger: { reason: string }[] | null };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    design_id: r.design_id,
    side: r.side,
    status: r.status,
    charged: (r.credit_ledger ?? []).map((l) => l.reason),
  }));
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
  const [mine, perIp, perCampaign, credits] = await Promise.all([
    opts.judge ? [] : shopperRows(opts.shopperId),
    opts.ipHash ? ipSpent(opts.ipHash) : 0,
    campaignSpent(opts.campaignId),
    creditStatus(),
  ]);
  const code = capRefusal({
    perDesign: shopperSpend(mine, opts.designId),
    perShopper: shopperSpend(mine),
    perIp,
    perCampaign,
    campaignCap: opts.campaignCap,
    creditsStopped: credits.stopped,
  });
  if (code) throw new HttpError(code === "CREDIT_STOP" ? 503 : 429, CAP_MESSAGES[code], code);
}
