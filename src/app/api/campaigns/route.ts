import { designerFromRequest } from "@/lib/auth";
import { handle, json, parseJson } from "@/lib/http";
import { slugify } from "@/lib/format";
import { randomToken } from "@/lib/crypto";
import { campaignCreate } from "@/lib/validation/schemas";

export const POST = handle(async (req: Request) => {
  const { supabase, user } = await designerFromRequest();
  const body = await parseJson(req, campaignCreate);
  const suffix = randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4) || "x";
  const slug = `${slugify(`${body.brandName} ${body.title}`)}-${suffix}`;

  const { data, error } = await supabase
    .from("campaigns")
    .insert({
      designer_id: user.id,
      slug,
      title: body.title,
      brand_name: body.brandName,
      closes_at: body.closesAt.toISOString(),
      deposit_pct: body.depositPct,
      photo_retention_days: body.photoRetentionDays,
      tryon_cap: body.tryonCap,
    })
    .select("id, slug")
    .single();
  if (error) throw error;
  return json(data, { status: 201 });
});
