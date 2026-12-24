import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { normaliseGarment, readUpload } from "@/lib/images";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { designFields } from "@/lib/validation/schemas";
import { checkFile, checkGarmentPhoto } from "@/lib/tryon/checks";
import { ownDesign } from "@/lib/design-actions";

const splitList = (v: FormDataEntryValue | null) =>
  typeof v === "string"
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/**
 * Edit a design while its campaign is still a draft (e.g. the v2 copy a CHANGE creates): its
 * name, description, price, colours, sizes, production numbers and, optionally, a new garment photo.
 * Live campaigns can't be edited: shoppers' answers would no longer match what they saw.
 */
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/designs/[id]">) => {
  const { id } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  const design = await ownDesign(supabase, id);
  if (design.campaigns.status !== "draft") {
    throw new HttpError(409, "Only designs in a draft campaign can be edited.", "NOT_DRAFT");
  }
  const form = await req.formData();
  const fields = designFields.safeParse({
    title: form.get("title"),
    description: form.get("description") || undefined,
    priceNgn: form.get("priceNgn"),
    colourways: splitList(form.get("colourways")),
    sizes: splitList(form.get("sizes")),
    allowsCustom: form.get("allowsCustom") === "on" || form.get("allowsCustom") === "true",
    minOrderPieces: form.get("minOrderPieces") || undefined,
    breakEvenPieces: form.get("breakEvenPieces") || undefined,
    moneyNeededNgn: String(form.get("moneyNeededNgn") ?? "").replace(/\D/g, "") || undefined,
  });
  if (!fields.success) throw new HttpError(422, fields.error.issues[0]?.message ?? "Invalid design", "INVALID");
  const f = fields.data;
  const update: Record<string, unknown> = {
    title: f.title,
    description: f.description ?? null,
    price_ngn: f.priceNgn,
    colourways: f.colourways,
    sizes: f.sizes,
    allows_custom: f.allowsCustom,
    min_order_pieces: f.minOrderPieces,
    break_even_pieces: f.breakEvenPieces,
    money_needed_ngn: f.moneyNeededNgn ?? null,
  };

  let warnings: string[] = [];
  const upload = form.get("garment");
  if (upload instanceof File && upload.size > 0) {
    const garment = await normaliseGarment(await readUpload(upload));
    const file = await checkFile(garment, "garment");
    const framing = file.ok ? await checkGarmentPhoto(garment) : null;
    const failures = [...file.failures, ...(framing?.failures ?? [])];
    const stop = failures.find((x) => x.severity === "block");
    if (stop) throw new HttpError(422, stop.message, stop.code);
    warnings = failures.map((x) => x.message);
    const path = `${user.id}/${design.campaign_id}/${crypto.randomUUID()}.jpg`;
    const up = await supabase.storage.from(BUCKETS.garments).upload(path, garment, { contentType: "image/jpeg" });
    if (up.error) throw up.error;
    update.garment_image_path = path;
  }

  const { error } = await supabase.from("designs").update(update).eq("id", id);
  if (error) throw error;
  // The replaced photo is no longer used by anything (a v2 copy has its own).
  const old = design.garment_image_path as string | null;
  if (update.garment_image_path && old) await adminClient().storage.from(BUCKETS.garments).remove([old]);
  return json({ ok: true, warnings });
});
