import { handle, HttpError, json } from "@/lib/http";
import { adminClient, BUCKETS, signedUrl } from "@/lib/supabase/admin";
import { refreshTryon } from "@/lib/tryon/pipeline";
import { currentShopperId } from "@/lib/shopper-session";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 30;

type Owner = { photos: { shopper_id: string; shoppers: { campaign_id: string } } };

/** Browser polls every 3 s. Returns status and a 10-minute signed URL once done. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/tryons/[id]">) => {
  const { id } = await ctx.params;

  // Ownership: the try-on's photo must belong to the shopper in this cookie.
  const { data: owner } = await adminClient()
    .from("tryons")
    .select("photos!inner(shopper_id, shoppers!inner(campaign_id))")
    .eq("id", id)
    .maybeSingle<Owner>();
  if (!owner) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
  const shopperId = await currentShopperId(owner.photos.shoppers.campaign_id);
  if (shopperId !== owner.photos.shopper_id) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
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
