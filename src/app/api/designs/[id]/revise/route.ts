import { detailsFor } from "@/lib/colourways";
import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { audit } from "@/lib/audit";
import { slugify } from "@/lib/format";
import { randomToken } from "@/lib/crypto";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { decisionMeta, ownDesign } from "@/lib/design-actions";

const V2 = " — v2";
const DRAFT_DAYS = 14;

/**
 * CHANGE: copy the design into a new draft campaign "[Campaign] — v2" with the verdict reason
 * pinned, so the designer can change its colour, price or length and test it again. The original
 * design is left exactly as it is. Repeating it reuses the same v2 draft and the same copy.
 */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/designs/[id]/revise">) => {
  const { id } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  const design = await ownDesign(supabase, id);
  const original = design.campaigns;
  const meta = await decisionMeta(design.campaign_id, id, "change");

  // One v2 draft per campaign: later CHANGEs on its other designs join it.
  let { data: v2 } = await supabase
    .from("campaigns")
    .select("id")
    .eq("revised_from", original.id)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (v2) {
    const { data: copy } = await supabase.from("designs").select("id").eq("campaign_id", v2.id).eq("revised_from", id).maybeSingle();
    if (copy) return json({ campaignId: v2.id, existing: true });
  } else {
    const title = `${original.title.slice(0, 80 - V2.length)}${V2}`;
    const suffix = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || "x";
    const created = await supabase
      .from("campaigns")
      .insert({
        designer_id: user.id,
        slug: `${slugify(`${original.brand_name} ${title}`)}-${suffix}`,
        title,
        brand_name: original.brand_name,
        closes_at: new Date(Date.now() + DRAFT_DAYS * 864e5).toISOString(),
        deposit_pct: original.deposit_pct,
        photo_retention_days: original.photo_retention_days,
        tryon_cap: original.tryon_cap,
        revised_from: original.id,
      })
      .select("id")
      .single<{ id: string }>();
    if (created.error) throw created.error;
    v2 = created.data;
  }

  const { count } = await supabase.from("designs").select("id", { count: "exact", head: true }).eq("campaign_id", v2.id);
  if ((count ?? 0) >= 5) throw new HttpError(409, "The v2 draft already has 5 designs, the most a campaign can have.", "TOO_MANY");

  // The copy gets its own garment image, so editing or deleting one never touches the other.
  let garmentPath: string | null = null;
  const from = design.garment_image_path as string | null;
  if (from) {
    garmentPath = `${user.id}/${v2.id}/${crypto.randomUUID()}.jpg`;
    const { error } = await adminClient().storage.from(BUCKETS.garments).copy(from, garmentPath);
    if (error) throw error;
  }

  // And its own back photo, if the design has one.
  let backPath: string | null = null;
  const fromBack = (design as { back_image_path?: string | null }).back_image_path ?? null;
  if (fromBack) {
    backPath = `${user.id}/${v2.id}/${crypto.randomUUID()}.jpg`;
    const { error } = await adminClient().storage.from(BUCKETS.garments).copy(fromBack, backPath);
    if (error) backPath = null;
  }

  // Colourway photos are copied too, for the same reason.
  const colourDetails = await Promise.all(
    detailsFor((design.colourways as string[] | undefined) ?? [], design.colour_details).map(async (c) => {
      if (!c.photo_path) return c;
      const to = `${user.id}/${v2.id}/colours/${crypto.randomUUID()}.jpg`;
      const { error } = await adminClient().storage.from(BUCKETS.garments).copy(c.photo_path, to);
      return { ...c, photo_path: error ? null : to };
    }),
  );

  const { error } = await supabase.from("designs").insert({
    campaign_id: v2.id,
    position: count ?? 0,
    title: design.title,
    description: design.description,
    price_ngn: design.price_ngn,
    audience: design.audience,
    garment_image_path: garmentPath,
    back_image_path: backPath,
    colourways: design.colourways,
    colour_details: colourDetails,
    patterned: design.patterned,
    allow_suggestions: design.allow_suggestions,
    sizes: design.sizes,
    sample_size: design.sample_size,
    allows_custom: design.allows_custom,
    min_order_pieces: design.min_order_pieces,
    break_even_pieces: design.break_even_pieces,
    money_needed_ngn: design.money_needed_ngn,
    revised_from: id,
    revision_note: meta.reason,
  });
  if (error) throw error;
  await audit(user.id, "design.revised", "design", id, { ...meta, v2CampaignId: v2.id });
  return json({ campaignId: v2.id }, { status: 201 });
});
