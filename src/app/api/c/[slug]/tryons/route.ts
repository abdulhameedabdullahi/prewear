import { campaignBySlug, designsFor } from "@/lib/campaigns";
import { handle, HttpError, json } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { startTryons } from "@/lib/tryon/pipeline";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/crypto";
import { z } from "zod";

// One id per shopper click: each design's Idempotency-Key is built from it and reused on retries.
const body = z.object({ clickId: z.uuid().optional() });

export const maxDuration = 60;

/** Start try-ons for every design (cache and credit guard first). */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/tryons">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`tryons:${shopperId}`, 5, 60_000);
  rateLimit(`tryons-ip:${clientIp(req)}`, 15, 60_000);

  const { data: photo } = await adminClient()
    .from("photos")
    .select("id, shopper_id, storage_path, sha256, timings")
    .eq("shopper_id", shopperId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; shopper_id: string; storage_path: string; sha256: string; timings: Record<string, number> | null }>();
  if (!photo) throw new HttpError(409, "Upload a photo first", "NO_PHOTO");

  const parsed = body.safeParse(await req.json().catch(() => ({})));
  const clickId = (parsed.success && parsed.data.clickId) || crypto.randomUUID();
  const designs = await designsFor(campaign.id);
  return json({ tryons: await startTryons(campaign, designs, photo, clickId.replace(/-/g, "")) });
});
