import { z } from "zod";
import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";

const body = z.object({ designId: z.uuid(), kind: z.enum(["shared", "saved"]) });

/**
 * The shopper saved or shared their own try-on of a design. Only the event is stored (once per
 * shopper, design and kind), never the image, and the dashboard shows counts only.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/shares">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`shares:${shopperId}`, 30, 60_000);
  const { designId, kind } = await parseJson(req, body);

  const db = adminClient();
  // Their own finished try-on of a design in this campaign: nothing else can be shared.
  const { count } = await db
    .from("tryons")
    .select("id, photos!inner(shopper_id), designs!inner(campaign_id)", { count: "exact", head: true })
    .eq("design_id", designId)
    .eq("status", "done")
    .eq("photos.shopper_id", shopperId)
    .eq("designs.campaign_id", campaign.id);
  if (!count) throw new HttpError(404, "No try-on of this design to share", "NOT_FOUND");

  const { error } = await db
    .from("design_shares")
    .upsert({ shopper_id: shopperId, design_id: designId, kind } as never, { onConflict: "shopper_id,design_id,kind", ignoreDuplicates: true });
  if (error) console.error("[shares]", error.message); // best-effort: never block the shopper
  return json({ ok: true });
});
