import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { audit } from "@/lib/audit";
import { campaignPatch } from "@/lib/validation/schemas";

/** Edit, publish or close a campaign. RLS limits this to the owner. */
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/campaigns/[id]">) => {
  const { id } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  const body = await parseJson(req, campaignPatch);

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.title) update.title = body.title;
  if (body.brandName) update.brand_name = body.brandName;
  if (body.closesAt) update.closes_at = body.closesAt.toISOString();
  if (body.depositPct) update.deposit_pct = body.depositPct;
  if (body.photoRetentionDays) update.photo_retention_days = body.photoRetentionDays;
  if (body.tryonCap !== undefined) update.tryon_cap = body.tryonCap;

  if (body.action === "publish") {
    const { count } = await supabase
      .from("designs")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", id);
    if (!count || count < 1) throw new HttpError(409, "Add at least one design before publishing", "NO_DESIGNS");
    update.status = "live";
    // The deposit pace ("Target at risk") is measured from here; republishing keeps the first date.
    const { data: current } = await supabase.from("campaigns").select("published_at").eq("id", id).maybeSingle();
    if (!current?.published_at) update.published_at = new Date().toISOString();
  }
  if (body.action === "close") {
    update.status = "closed";
    update.closed_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from("campaigns")
    .update(update)
    .eq("id", id)
    .select("id, status, slug")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Campaign not found", "NOT_FOUND");
  if (body.action === "close") await audit(user.id, "campaign.closed", "campaign", id);
  return json(data);
});
