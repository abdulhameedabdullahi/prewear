import { z } from "zod";
import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rate-limit";
import { detailsFor } from "@/lib/colourways";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((v) => v.toLowerCase());
const body = z.union([
  // Previewed an offered colourway (added once to colours_viewed).
  z.object({ designId: z.uuid(), colour: z.string().trim().min(1).max(40) }),
  // "This is the colour I'd buy": an offered colourway (name), or a suggested colour (hex only).
  z.object({ designId: z.uuid(), choose: z.object({ name: z.string().trim().min(1).max(40).nullable(), hex }) }),
]);

type DesignRow = { colourways: string[]; colour_details: unknown; allow_suggestions: boolean };

/**
 * The shopper's colours on one design: which offered colourways they previewed, and the colour
 * they'd buy. Stored on their reaction; the dashboard shows counts only.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/colours">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`colours:${shopperId}`, 60, 60_000);
  const input = await parseJson(req, body);

  const db = adminClient();
  const { data: design } = await db
    .from("designs")
    .select("colourways, colour_details, allow_suggestions")
    .eq("id", input.designId)
    .eq("campaign_id", campaign.id)
    .maybeSingle<DesignRow>();
  if (!design) throw new HttpError(404, "Design not found", "NOT_FOUND");
  const offered = (name: string | null) => design.colourways.find((c) => c.toLowerCase() === name?.toLowerCase()) ?? null;

  if ("choose" in input) {
    const name = offered(input.choose.name);
    if (input.choose.name && !name) throw new HttpError(404, "Colourway not found", "NOT_FOUND");
    if (!name && !design.allow_suggestions) throw new HttpError(422, "This design takes offered colours only", "NO_SUGGESTIONS");
    // An offered colourway keeps the designer's own shade; a suggestion keeps the shopper's.
    const shade = name ? (detailsFor(design.colourways, design.colour_details).find((c) => c.name === name)?.hex ?? input.choose.hex) : input.choose.hex;
    const { error } = await db
      .from("reactions")
      .upsert(
        { shopper_id: shopperId, design_id: input.designId, colour: name, colour_hex: shade, colour_suggested: !name } as never,
        { onConflict: "shopper_id,design_id" },
      );
    if (error) throw error;
    return json({ ok: true, colour: { name, hex: shade, suggested: !name } });
  }

  const name = offered(input.colour);
  if (!name) throw new HttpError(404, "Colourway not found", "NOT_FOUND");
  const { data: row } = await db
    .from("reactions")
    .select("colours_viewed")
    .eq("shopper_id", shopperId)
    .eq("design_id", input.designId)
    .maybeSingle<{ colours_viewed: string[] }>();
  const viewed = row?.colours_viewed ?? [];
  if (!viewed.includes(name)) {
    const { error } = await db
      .from("reactions")
      .upsert({ shopper_id: shopperId, design_id: input.designId, colours_viewed: [...viewed, name] } as never, {
        onConflict: "shopper_id,design_id",
      });
    if (error) console.error("[colours]", error.message); // best-effort
  }
  return json({ ok: true });
});
