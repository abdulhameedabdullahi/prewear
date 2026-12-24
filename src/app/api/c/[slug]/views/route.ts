import { z } from "zod";
import { campaignBySlug } from "@/lib/campaigns";
import { handle, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { recordViews } from "@/lib/design-views";
import { rateLimit } from "@/lib/rate-limit";

/** The shopper opened these designs in the gallery (exposure: "saw" against "tried"). */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/views">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`views:${shopperId}`, 60, 60_000);
  const { designIds } = await parseJson(req, z.object({ designIds: z.array(z.uuid()).max(20) }));
  await recordViews(shopperId, campaign.id, designIds);
  return json({ ok: true });
});
