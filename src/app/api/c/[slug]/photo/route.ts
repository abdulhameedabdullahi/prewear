import { campaignBySlug } from "@/lib/campaigns";
import { z } from "zod";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { normalisePhoto, readUpload } from "@/lib/images";
import { checkFile, checkNotSameImage, checkShopperPhoto, dHash, type CheckFailure } from "@/lib/tryon/checks";
import { campaignGarments } from "@/lib/tryon/pipeline";
import { clientIp, sha256 } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { poseSchema } from "@/lib/validation/schemas";
import { audit } from "@/lib/audit";
import { deleteShopperPhotos } from "@/lib/photo-deletion";

/**
 * F8 checks, in order, stopping at the first that fails. Nothing is stored and no credit is
 * spent: file, then light, blur and EXIF, then "is this one of the campaign's garment photos?".
 */
async function photoProblems(clean: Buffer, campaignId: string): Promise<CheckFailure[]> {
  const blocking = (f: CheckFailure) => f.severity === "block";
  const file = await checkFile(clean, "person");
  if (!file.ok) return file.failures.filter(blocking);
  const quality = await checkShopperPhoto(clean);
  if (!quality.ok) return quality.failures.filter(blocking);
  for (const garment of await campaignGarments(campaignId)) {
    const same = await checkNotSameImage(clean, garment.bytes);
    if (!same.ok) return same.failures;
  }
  return [];
}

/** F7 + F8: upload (already resized in the browser), strip EXIF, hash, store privately, quality check. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/photo">) => {
  const receivedAt = Date.now();
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`photo:${shopperId}`, 6, 10 * 60_000);
  rateLimit(`photo-ip:${clientIp(req)}`, 20, 10 * 60_000);

  const form = await req.formData();
  // Latency stage "submitted": when the shopper tapped, on the phone's clock, moved onto ours by
  // the gap between the phone sending the request and us receiving it.
  const tapped = Number(form.get("submittedAt"));
  const sent = Number(form.get("sentAt"));
  const submitted =
    Number.isFinite(tapped) && Number.isFinite(sent) && tapped > 0 && sent >= tapped && sent - tapped < 120_000
      ? receivedAt - (sent - tapped)
      : receivedAt;
  const clean = await normalisePhoto(await readUpload(form.get("photo") as File | null));
  const problems = await photoProblems(clean, campaign.id);
  if (problems.length) {
    return json({ ok: false, problems: problems.map((p) => p.message), codes: problems.map((p) => p.code) }, { status: 422 });
  }

  const hash = sha256(clean);
  const db = adminClient();
  const path = `${campaign.id}/${shopperId}/${hash}.jpg`;
  const up = await db.storage
    .from(BUCKETS.photos)
    .upload(path, clean, { contentType: "image/jpeg", upsert: true });
  if (up.error) throw up.error;

  const { data, error } = await db
    .from("photos")
    .insert({ shopper_id: shopperId, storage_path: path, sha256: hash, pose: parsePose(form.get("pose")), dhash: (await dHash(clean)).toString(16).padStart(16, "0"), timings: { submitted, uploaded: Date.now() } } as never)
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;
  await audit(`shopper:${shopperId}`, "photo.uploaded", "photo", data.id);
  return json({ ok: true, photoId: data.id }, { status: 201 });
});

/**
 * F20 demo mode: use a seeded, consenting sample model instead of your own photo.
 * The new row shares the sample's hash, so every try-on is served from the cache (0 credits).
 */
export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/photo">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  if (!campaign.is_demo) throw new HttpError(404, "Not found", "NOT_FOUND");
  const shopperId = await requireShopper(campaign.id);
  const { samplePhotoId } = await parseJson(req, z.object({ samplePhotoId: z.uuid() }));

  const db = adminClient();
  const { data: sample } = await db
    .from("photos")
    .select("storage_path, sha256, shoppers!inner(campaign_id)")
    .eq("id", samplePhotoId)
    .eq("shoppers.campaign_id", campaign.id)
    .like("storage_path", "demo/%")
    .is("deleted_at", null)
    .maybeSingle<{ storage_path: string; sha256: string }>();
  if (!sample) throw new HttpError(404, "Sample not found", "NOT_FOUND");

  const { data, error } = await db
    .from("photos")
    .insert({ shopper_id: shopperId, storage_path: sample.storage_path, sha256: sample.sha256 } as never)
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;
  return json({ ok: true, photoId: data.id }, { status: 201 });
});

/** Delete my photo and results, any time (PRD: Consent). */
export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/c/[slug]/photo">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await requireShopper(campaign.id);
  const deleted = await deleteShopperPhotos({ shopperIds: [shopperId] });
  await audit(`shopper:${shopperId}`, "photo.deleted", "shopper", shopperId, { count: deleted, by: "shopper" });
  return json({ ok: true, deleted });
});

/** The browser's body landmarks for this photo: 33 points, fractions of the frame. Anything else is dropped. */
function parsePose(raw: FormDataEntryValue | null) {
  if (typeof raw !== "string" || raw.length > 8_000) return null;
  try {
    const parsed = poseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
