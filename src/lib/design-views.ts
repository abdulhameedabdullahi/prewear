import "server-only";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Exposure: record that a shopper saw these designs (first time only). Best-effort: a lost view
 * must never break the flow, so errors are logged, not thrown.
 */
export async function recordViews(shopperId: string, campaignId: string, designIds: string[]) {
  if (!designIds.length) return;
  const db = adminClient();
  const { data } = await db.from("designs").select("id").eq("campaign_id", campaignId).in("id", designIds);
  const rows = ((data ?? []) as { id: string }[]).map((d) => ({ shopper_id: shopperId, design_id: d.id }));
  if (!rows.length) return;
  const { error } = await db.from("design_views").upsert(rows as never, { onConflict: "shopper_id,design_id", ignoreDuplicates: true });
  if (error) console.error("[views]", error.message);
}
