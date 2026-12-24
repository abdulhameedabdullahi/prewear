import { z } from "zod";
import { campaignBySlug, designsFor } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { sizeChoices } from "@/lib/sizes";

const body = z.object({ size: z.string().trim().min(1).max(20).nullable() });

/**
 * "What size do you usually wear?": optional, answered from the designer's own size list. Only
 * the size label is kept. It is never guessed from the photo, and no measurement is taken from
 * any image. null clears it (the shopper skipped).
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/size">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  const { size } = await parseJson(req, body);

  let value: string | null = null;
  if (size) {
    const choices = sizeChoices((await designsFor(campaign.id)).map((d) => d.sizes));
    value = choices.find((c) => c.toLowerCase() === size.toLowerCase()) ?? null;
    if (!value) throw new HttpError(422, "Pick one of the sizes shown", "INVALID");
  }
  const { error } = await adminClient().from("shoppers").update({ usual_size: value } as never).eq("id", shopperId);
  if (error) throw error;
  return json({ ok: true, size: value });
});
