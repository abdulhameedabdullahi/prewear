import { z } from "zod";
import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";

const body = z.object({ designId: z.uuid(), colour: z.string().trim().min(1).max(40) });

/**
 * The shopper previewed a colourway on their own try-on. Added (once) to their reaction's
 * colours_viewed; the colourway they choose is the reaction's own colour.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/colours">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`colours:${shopperId}`, 60, 60_000);
  const { designId, colour } = await parseJson(req, body);

  const db = adminClient();
  const { data: design } = await db
    .from("designs")
    .select("colourways")
    .eq("id", designId)
    .eq("campaign_id", campaign.id)
    .maybeSingle<{ colourways: string[] }>();
  const name = design?.colourways.find((c) => c.toLowerCase() === colour.toLowerCase());
  if (!name) throw new HttpError(404, "Colourway not found", "NOT_FOUND");

  const { data: row } = await db
    .from("reactions")
    .select("colours_viewed")
    .eq("shopper_id", shopperId)
    .eq("design_id", designId)
    .maybeSingle<{ colours_viewed: string[] }>();
  const viewed = row?.colours_viewed ?? [];
  if (!viewed.includes(name)) {
    const { error } = await db
      .from("reactions")
      .upsert({ shopper_id: shopperId, design_id: designId, colours_viewed: [...viewed, name] } as never, {
        onConflict: "shopper_id,design_id",
      });
    if (error) console.error("[colours]", error.message); // best-effort
  }
  return json({ ok: true });
});
