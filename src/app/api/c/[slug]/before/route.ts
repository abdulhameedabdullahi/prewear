import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { beforeBody } from "@/lib/validation/schemas";
import { recordViews } from "@/lib/design-views";

/**
 * "Sample vs. you": the shopper's answer to each design's sample photo, before the try-on.
 * Creates the one reactions row per shopper per design; the after-try-on reaction completes it.
 * Answered once: never overwritten, and refused once the shopper has uploaded a photo, so an
 * answer given after seeing a try-on can't be recorded as "before".
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/before">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  const body = await parseJson(req, beforeBody);

  const db = adminClient();
  const { count: photos } = await db
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("shopper_id", shopperId);
  if (photos) throw new HttpError(409, "You’ve already seen your try-ons.", "AFTER_TRYON");

  const { data: designs } = await db.from("designs").select("id").eq("campaign_id", campaign.id);
  const valid = new Set(((designs ?? []) as { id: string }[]).map((d) => d.id));
  const at = new Date().toISOString();
  const rows = body.answers
    .filter((a) => valid.has(a.designId))
    .map((a) => ({ shopper_id: shopperId, design_id: a.designId, before_choice: a.choice, before_at: at }));
  if (rows.length) {
    const { error } = await db
      .from("reactions")
      .upsert(rows as never, { onConflict: "shopper_id,design_id", ignoreDuplicates: true });
    if (error) throw error;
  }
  // Every design is on the "before" screen, answered or not: they all count as seen.
  await recordViews(shopperId, campaign.id, body.answers.map((a) => a.designId));
  return json({ ok: true });
});
