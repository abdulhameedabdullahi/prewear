import { handle, HttpError, json } from "@/lib/http";
import { adminClient, BUCKETS, signedUrl } from "@/lib/supabase/admin";
import { refreshTryon } from "@/lib/tryon/pipeline";
import { currentShopperId } from "@/lib/shopper-session";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 30;

type Owner = { photo_hash: string; designs: { campaign_id: string } };

/** Browser polls every 3 s. Returns status and a 10-minute signed URL once done. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/tryons/[id]">) => {
  const { id } = await ctx.params;
  const db = adminClient();

  // Ownership: the shopper in this cookie must hold a live photo with the same hash.
  // (Cached results are shared by hash, so this also covers demo sample models.)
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
  rateLimit(`poll:${shopperId}`, 60, 60_000);

  const row = await refreshTryon(id);
  const resultUrl =
    row.status === "done" && row.result_path ? await signedUrl(BUCKETS.results, row.result_path) : null;
  return json(
    {
      id: row.id,
      designId: row.design_id,
      status: row.status,
      resultUrl,
      error: row.status === "failed" ? row.error : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});
