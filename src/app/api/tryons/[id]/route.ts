import { handle, json } from "@/lib/http";
import { BUCKETS, signedUrl } from "@/lib/supabase/admin";
import { queueInfo, refreshTryon, SUSPECT_MESSAGE } from "@/lib/tryon/pipeline";
import { isMockJob } from "@/lib/tryon/provider";
import { shopperForTryon } from "@/lib/tryon/ownership";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 30;

/**
 * Browser polls every 2.5 s (Clothsy recommends 2–3 s); each poll also moves the start queue. Returns status and a 10-minute signed URL once done. A suspect result
 * (failed our checks) never gets a URL: the shopper sees SUSPECT_MESSAGE instead.
 */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/tryons/[id]">) => {
  const { id } = await ctx.params;
  const shopperId = await shopperForTryon(id);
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
      mock: isMockJob(row.clothsy_id),
      queue: await queueInfo(row),
      errorCode: row.status === "failed" ? row.error_code : null,
      error: row.status === "failed" ? row.error : row.status === "suspect" ? SUSPECT_MESSAGE : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});
