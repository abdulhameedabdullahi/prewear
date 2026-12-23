import "server-only";
import { HttpError } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { currentShopperId } from "@/lib/shopper-session";

type Owner = { photo_hash: string; designs: { campaign_id: string } };

/**
 * The shopper in this cookie must hold a live photo with the try-on's hash. (Cached results are
 * shared by hash, so this also covers demo sample models.) Anything else is a 404.
 */
export async function shopperForTryon(id: string): Promise<string> {
  const db = adminClient();
  const { data: owner } = await db
    .from("tryons")
    .select("photo_hash, designs!inner(campaign_id)")
    .eq("id", id)
    .maybeSingle<Owner>();
  if (!owner) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
  const shopperId = await currentShopperId(owner.designs.campaign_id);
  if (!shopperId) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
  const { count } = await db
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("shopper_id", shopperId)
    .eq("sha256", owner.photo_hash)
    .is("deleted_at", null);
  if (!count) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
  return shopperId;
}
