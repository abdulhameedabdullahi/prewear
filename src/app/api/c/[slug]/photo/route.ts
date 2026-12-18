import { campaignBySlug } from "@/lib/campaigns";
import { handle, json } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { normalisePhoto, readUpload } from "@/lib/images";
import { checkPhoto } from "@/lib/photo-check";
import { clientIp, sha256 } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { deleteShopperPhotos } from "@/lib/photo-deletion";

/** F7 + F8: upload (already resized in the browser), strip EXIF, hash, store privately, quality check. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/photo">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  rateLimit(`photo:${shopperId}`, 6, 10 * 60_000);
  rateLimit(`photo-ip:${clientIp(req)}`, 20, 10 * 60_000);

  const form = await req.formData();
  const clean = await normalisePhoto(await readUpload(form.get("photo") as File | null));
  const check = await checkPhoto(clean);
  if (!check.ok) return json({ ok: false, problems: check.problems }, { status: 422 });

  const hash = sha256(clean);
  const db = adminClient();
  const path = `${campaign.id}/${shopperId}/${hash}.jpg`;
  const up = await db.storage
    .from(BUCKETS.photos)
    .upload(path, clean, { contentType: "image/jpeg", upsert: true });
  if (up.error) throw up.error;

  const { data, error } = await db
    .from("photos")
    .insert({ shopper_id: shopperId, storage_path: path, sha256: hash } as never)
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;
  await audit(`shopper:${shopperId}`, "photo.uploaded", "photo", data.id);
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
