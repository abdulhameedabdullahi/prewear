import { campaignBySlug, designsFor } from "@/lib/campaigns";
import { handle, HttpError, json } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { startTryons } from "@/lib/tryon/pipeline";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, saltedHash } from "@/lib/crypto";
import { z } from "zod";

// One id per shopper click: each design's Idempotency-Key is built from it and reused on retries.
// designIds: the designs left by the shopper's "Show me" filter; only those are tried on.
// side "back": a back view, from the shopper's latest back photo, for designs with a back photo.
const body = z.object({
  clickId: z.uuid().optional(),
  designIds: z.array(z.uuid()).max(20).optional(),
  side: z.enum(["front", "back"]).optional(),
});

export const maxDuration = 60;

/** Start try-ons for every design the shopper is shown (cache and credit guard first). */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/tryons">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`tryons:${shopperId}`, 5, 60_000);
  rateLimit(`tryons-ip:${clientIp(req)}`, 15, 60_000);

  const parsed = body.safeParse(await req.json().catch(() => ({})));
  const side = (parsed.success && parsed.data.side) || "front";
  const { data: photo } = await adminClient()
    .from("photos")
    .select("id, shopper_id, side, storage_path, sha256, dhash, timings, shoppers!inner(judge_at)")
    .eq("shopper_id", shopperId)
    .eq("side", side)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{
      id: string;
      shopper_id: string;
      side: "front" | "back";
      storage_path: string;
      sha256: string;
      dhash: string | null;
      timings: Record<string, number> | null;
      shoppers: { judge_at: string | null };
    }>();
  if (!photo) throw new HttpError(409, side === "back" ? "Add a photo of your back first" : "Upload a photo first", "NO_PHOTO");

  const clickId = (parsed.success && parsed.data.clickId) || crypto.randomUUID();
  const wanted = parsed.success && parsed.data.designIds ? new Set(parsed.data.designIds) : null;
  // A back view is asked for one design at a time, and only where the designer gave a back photo.
  const designs = (await designsFor(campaign.id)).filter(
    (d) => (!wanted || wanted.has(d.id)) && (side === "front" || (wanted && d.back_image_path)),
  );
  if (!designs.length) throw new HttpError(422, "Choose at least one design to try on", "NO_DESIGNS");
  const ip = clientIp(req);
  const who = { ipHash: ip === "unknown" ? null : saltedHash(`ip:${ip}`), judge: Boolean(photo.shoppers.judge_at) };
  return json({ tryons: await startTryons(campaign, designs, photo, clickId.replace(/-/g, ""), who) });
});
