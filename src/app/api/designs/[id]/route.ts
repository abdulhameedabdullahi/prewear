import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { normaliseGarment, readUpload } from "@/lib/images";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { designFields } from "@/lib/validation/schemas";
import { checkFile, checkGarmentPhoto } from "@/lib/tryon/checks";
import { ownDesign } from "@/lib/design-actions";
import { storeFabric } from "@/lib/fabric";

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
  const form = await req.formData();
  // Live campaigns: only a garment photo Clothsy refused may be replaced (GARMENT_REJECTED), so
  // try-ons work again. Nothing shoppers have answered about changes: they couldn't try it on.
  const blocked = Boolean(design.tryon_blocked_reason);
  if (design.campaigns.status !== "draft") {
    if (!blocked || form.get("replaceGarmentOnly") !== "1") {
      throw new HttpError(409, "Only designs in a draft campaign can be edited.", "NOT_DRAFT");
    }
    return replaceGarment(supabase, user.id, design, form.get("garment"));
  }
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
    const stored = await storeGarment(supabase, user.id, design.campaign_id, upload);
    warnings = stored.warnings;
    update.garment_image_path = stored.path;
    // A new photo gets a fresh chance at Clothsy.
    update.tryon_blocked_reason = null;
    update.clothsy_image_id = null;
  }

  // Optional fabric close-up: a new one replaces the old; "removeFabric" takes it away.
  const oldFabric = (design as { fabric_image_path?: string | null }).fabric_image_path ?? null;
  const fabricPath = await storeFabric(supabase, user.id, design.campaign_id, form.get("fabric"));
  if (fabricPath) update.fabric_image_path = fabricPath;
  else if (form.get("removeFabric") === "1") update.fabric_image_path = null;

  const { error } = await supabase.from("designs").update(update).eq("id", id);
  if (error) throw error;
  // The replaced photos are no longer used by anything (a v2 copy has its own).
  const old = design.garment_image_path as string | null;
  const unused = [update.garment_image_path && old, "fabric_image_path" in update && oldFabric].filter(
    (p): p is string => typeof p === "string",
  );
  if (unused.length) await adminClient().storage.from(BUCKETS.garments).remove(unused);
  return json({ ok: true, warnings });
});

type Supabase = Awaited<ReturnType<typeof designerFromRequest>>["supabase"];

/** Check and store a new garment photo; a blocking problem refuses it before it's stored. */
async function storeGarment(supabase: Supabase, userId: string, campaignId: string, upload: File) {
  const garment = await normaliseGarment(await readUpload(upload));
  const file = await checkFile(garment, "garment");
  const framing = file.ok ? await checkGarmentPhoto(garment) : null;
  const failures = [...file.failures, ...(framing?.failures ?? [])];
  const stop = failures.find((x) => x.severity === "block");
  if (stop) throw new HttpError(422, stop.message, stop.code);
  const path = `${userId}/${campaignId}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(BUCKETS.garments).upload(path, garment, { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  return { path, warnings: failures.map((x) => x.message) };
}

async function replaceGarment(
  supabase: Supabase,
  userId: string,
  design: { id: string; campaign_id: string; garment_image_path?: unknown },
  upload: FormDataEntryValue | null,
) {
  if (!(upload instanceof File) || upload.size === 0) throw new HttpError(422, "Choose a new garment photo", "NO_FILE");
  const stored = await storeGarment(supabase, userId, design.campaign_id, upload);
  const { error } = await supabase
    .from("designs")
    .update({ garment_image_path: stored.path, tryon_blocked_reason: null, clothsy_image_id: null })
    .eq("id", design.id);
  if (error) throw error;
  const old = design.garment_image_path as string | null;
  if (old) await adminClient().storage.from(BUCKETS.garments).remove([old]);
  return json({ ok: true, warnings: stored.warnings });
}
