import { campaignBySlug } from "@/lib/campaigns";
import { z } from "zod";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { normalisePhoto, readUpload } from "@/lib/images";
import { checkFile, checkNotSameImage, checkShopperPhoto, dHash, type CheckFailure } from "@/lib/tryon/checks";
import { campaignGarments } from "@/lib/tryon/pipeline";
import { hexDistance } from "@/lib/tryon/caps";
import { clientIp, sha256 } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { poseSchema } from "@/lib/validation/schemas";
import { audit } from "@/lib/audit";
import { deleteShopperPhotos } from "@/lib/photo-deletion";
import { CONSENT_TEXT_VERSION } from "@/lib/consent";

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
  // "back": a photo of the shopper facing away, for the back view of designs with a back photo.
  const side = form.get("side") === "back" ? "back" : "front";
  const db = adminClient();
  if (side === "back") await assertBackViewPossible(db, campaign.id, shopperId);
  const clean = await normalisePhoto(await readUpload(form.get("photo") as File | null));
  const problems = await photoProblems(clean, campaign.id);
  if (!problems.length && side === "back") problems.push(...(await sameAsFront(db, shopperId, clean)));
  if (problems.length) {
    return json({ ok: false, problems: problems.map((p) => p.message), codes: problems.map((p) => p.code) }, { status: 422 });
  }

  const hash = sha256(clean);
  const path = `${campaign.id}/${shopperId}/${hash}.jpg`;
  const up = await db.storage
    .from(BUCKETS.photos)
    .upload(path, clean, { contentType: "image/jpeg", upsert: true });
  if (up.error) throw up.error;

  const { data, error } = await db
    .from("photos")
    .insert({ shopper_id: shopperId, side, storage_path: path, sha256: hash, pose: parsePose(form.get("pose")), dhash: (await dHash(clean)).toString(16).padStart(16, "0"), timings: { submitted, uploaded: Date.now() } } as never)
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;
  await audit(`shopper:${shopperId}`, "photo.uploaded", "photo", data.id, { side });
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

type Db = ReturnType<typeof adminClient>;

/** A back photo needs a front photo first (the back view comes after it) and a design with a back photo. */
async function assertBackViewPossible(db: Db, campaignId: string, shopperId: string) {
  const [{ count: fronts }, { count: backs }] = await Promise.all([
    db.from("photos").select("id", { count: "exact", head: true }).eq("shopper_id", shopperId).eq("side", "front").is("deleted_at", null),
    db.from("designs").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).not("back_image_path", "is", null),
  ]);
  if (!fronts) throw new HttpError(409, "Add a photo of your front first.", "NO_PHOTO");
  if (!backs) throw new HttpError(409, "No design here has a back view.", "NO_BACK_IMAGE");
  // Consent given before the text covered back photos doesn't cover one: ask again first.
  const { data: consent } = await db
    .from("consents")
    .select("consent_text_version")
    .eq("shopper_id", shopperId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ consent_text_version: string }>();
  if (consent?.consent_text_version !== CONSENT_TEXT_VERSION) {
    throw new HttpError(409, "Please read and accept the updated consent, which covers a photo of your back.", "CONSENT_UPDATED");
  }
}

/**
 * A back photo this close to the front one (dHash bits, 0–64) is the same picture sent again.
 * Much stricter than the garment check (6): a real back photo, taken in the same spot and pose,
 * can look alike at that coarse scale, and must not be refused. Re-sending the same file always
 * matches (identical bytes after clean-up, or distance 0–2).
 */
const SAME_AS_FRONT_MAX_DISTANCE = 2;

/** The same picture as their front photo: the back view needs them facing away. */
async function sameAsFront(db: Db, shopperId: string, clean: Buffer): Promise<CheckFailure[]> {
  const { data: front } = await db
    .from("photos")
    .select("sha256, dhash")
    .eq("shopper_id", shopperId)
    .eq("side", "front")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ sha256: string; dhash: string | null }>();
  if (!front) return [];
  const mine = (await dHash(clean)).toString(16).padStart(16, "0");
  const same = front.sha256 === sha256(clean) || (!!front.dhash && hexDistance(front.dhash, mine) <= SAME_AS_FRONT_MAX_DISTANCE);
  return same
    ? [
        {
          code: "SAME_IMAGE",
          severity: "block",
          message: "That’s the same photo as your front one. Turn around so your back faces the camera, and take a new one.",
        },
      ]
    : [];
}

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
