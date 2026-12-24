import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { reactionBody } from "@/lib/validation/schemas";

/** F12: buy / maybe / no, with colour and size or custom measurements. One per shopper per design. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/reactions">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  const body = await parseJson(req, reactionBody);

  const db = adminClient();
  const { data: design } = await db
    .from("designs")
    .select("id, colourways")
    .eq("id", body.designId)
    .eq("campaign_id", campaign.id)
    .maybeSingle<{ id: string; colourways: string[] }>();
  if (!design) throw new HttpError(404, "Design not found", "NOT_FOUND");

  // The colourway chosen in the colour preview: kept only if it is one of this design's.
  const colour = design.colourways.find((c) => c.toLowerCase() === body.colour?.toLowerCase()) ?? null;
  const { error } = await db.from("reactions").upsert(
    {
      shopper_id: shopperId,
      design_id: body.designId,
      choice: body.choice,
      colour,
      size: body.size ?? null,
      measurements: body.measurements ?? null,
      updated_at: new Date().toISOString(),
    } as never,
    { onConflict: "shopper_id,design_id" },
  );
  if (error) throw error;
  return json({ ok: true });
});
