import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { normaliseGarment, readUpload } from "@/lib/images";
import { BUCKETS } from "@/lib/supabase/admin";
import { allowSuggestions, parseDesignForm } from "@/lib/design-form";
import { checkFile, checkGarmentPhoto } from "@/lib/tryon/checks";
import { storeColourDetails, storeFabric } from "@/lib/fabric";

/** Multipart: garment image + fields. Uploads with the designer's own session (storage RLS). */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/campaigns/[id]/designs">) => {
  const { id: campaignId } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  const form = await req.formData();

  const f = parseDesignForm(form);

  const { data: campaign } = await supabase.from("campaigns").select("id").eq("id", campaignId).maybeSingle();
  if (!campaign) throw new HttpError(404, "Campaign not found", "NOT_FOUND");
  const { count } = await supabase
    .from("designs")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId);
  if ((count ?? 0) >= 5) throw new HttpError(409, "A campaign can have at most 5 designs", "TOO_MANY");

  const garment = await normaliseGarment(await readUpload(form.get("garment") as File | null));
  // Catch a garment photo that would waste shoppers' try-ons, before it's stored.
  const file = await checkFile(garment, "garment");
  const framing = file.ok ? await checkGarmentPhoto(garment) : null;
  const failures = [...file.failures, ...(framing?.failures ?? [])];
  const stop = failures.find((f) => f.severity === "block");
  if (stop) throw new HttpError(422, stop.message, stop.code);

  const path = `${user.id}/${campaignId}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(BUCKETS.garments).upload(path, garment, { contentType: "image/jpeg" });
  if (up.error) throw up.error;

  const fabricPath = await storeFabric(supabase, user.id, campaignId, form.get("fabric"));
  const colours = await storeColourDetails(supabase, user.id, campaignId, form, f.colourways, []);

  const { data, error } = await supabase
    .from("designs")
    .insert({
      campaign_id: campaignId,
      position: count ?? 0,
      title: f.title,
      description: f.description ?? null,
      price_ngn: f.priceNgn,
      audience: f.audience,
      garment_image_path: path,
      colourways: f.colourways,
      colour_details: colours.details,
      patterned: form.get("patterned") === "on",
      // "Let customers suggest other colours": on unless the designer unticks it.
      allow_suggestions: allowSuggestions(form),
      sizes: f.sizes,
      sample_size: f.sampleSize,
      allows_custom: f.allowsCustom,
      min_order_pieces: f.minOrderPieces,
      break_even_pieces: f.breakEvenPieces,
      money_needed_ngn: f.moneyNeededNgn ?? null,
      fabric_image_path: fabricPath,
    })
    .select("id")
    .single();
  if (error) throw error;
  return json({ ...data, warnings: failures.map((f) => f.message) }, { status: 201 });
});
