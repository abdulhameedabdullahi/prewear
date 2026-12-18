import "server-only";
import { adminClient, BUCKETS, signedUrl } from "@/lib/supabase/admin";
import { provider } from "@/lib/tryon/provider";
import { assertCanSpend } from "@/lib/tryon/credit-guard";
import { toWatermarkedWebp } from "@/lib/images";
import { HttpError } from "@/lib/http";
import type { Campaign, Design } from "@/lib/campaigns";

export type TryOnRow = {
  id: string;
  photo_id: string;
  photo_hash: string;
  design_id: string;
  clothsy_id: string | null;
  status: "pending" | "done" | "failed";
  result_path: string | null;
  error: string | null;
  created_at: string;
};

type Photo = { id: string; shopper_id: string; storage_path: string; sha256: string };

/** Clothsy has to fetch the photo, so give it a little longer than the browser-facing TTL. */
const PROVIDER_URL_TTL = 30 * 60;

async function findCached(photoHash: string, designId: string) {
  const { data } = await adminClient()
    .from("tryons")
    .select("*")
    .eq("photo_hash", photoHash)
    .eq("design_id", designId)
    .neq("status", "failed")
    .maybeSingle<TryOnRow>();
  return data;
}

async function startOne(campaign: Campaign, design: Design, photo: Photo): Promise<TryOnRow> {
  const db = adminClient();

  // F11 cache: never re-run a finished (or running) pair.
  const cached = await findCached(photo.sha256, design.id);
  if (cached) return cached;

  if (!design.garment_image_path) throw new HttpError(409, "Design has no garment image", "NO_GARMENT");
  await assertCanSpend({ shopperId: photo.shopper_id, campaignId: campaign.id, campaignCap: campaign.tryon_cap });

  const { data: row, error } = await db
    .from("tryons")
    .insert({ photo_id: photo.id, photo_hash: photo.sha256, design_id: design.id, status: "pending" } as never)
    .select("*")
    .single<TryOnRow>();
  if (error) {
    // Unique (photo_hash, design_id) race: someone else just started it.
    const again = await findCached(photo.sha256, design.id);
    if (again) return again;
    throw error;
  }

  try {
    const [personUrl, garmentUrl] = await Promise.all([
      signedUrl(BUCKETS.photos, photo.storage_path, PROVIDER_URL_TTL),
      signedUrl(BUCKETS.garments, design.garment_image_path, PROVIDER_URL_TTL),
    ]);
    const created = await provider().create({
      personUrl,
      garmentUrl,
      title: design.title,
      idempotencyKey: row.id,
    });
    await db.from("tryons").update({ clothsy_id: created.id } as never).eq("id", row.id);
    return { ...row, clothsy_id: created.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Try-on could not start";
    await db.from("tryons").update({ status: "failed", error: message, finished_at: new Date().toISOString() } as never).eq("id", row.id);
    return { ...row, status: "failed", error: message };
  }
}

/** Start try-ons for every design in parallel. A failure on one never blocks the others. */
export async function startTryons(campaign: Campaign, designs: Design[], photo: Photo) {
  const results = await Promise.allSettled(designs.map((d) => startOne(campaign, d, photo)));
  return results.map((r, i) =>
    r.status === "fulfilled"
      ? { designId: designs[i].id, tryonId: r.value.id, status: r.value.status }
      : {
          designId: designs[i].id,
          tryonId: null,
          status: "failed" as const,
          error: r.reason instanceof HttpError ? r.reason.message : "Try-on could not start",
          code: r.reason instanceof HttpError ? r.reason.code : undefined,
        },
  );
}

/** Poll once. Only talks to the provider while the row is pending. */
export async function refreshTryon(id: string) {
  const db = adminClient();
  const { data: row } = await db.from("tryons").select("*").eq("id", id).maybeSingle<TryOnRow>();
  if (!row) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
  if (row.status !== "pending" || !row.clothsy_id) return row;

  const remote = await provider().retrieve(row.clothsy_id);
  if (remote.status === "pending") return row;

  const finishedAt = new Date();
  const latency = finishedAt.getTime() - new Date(row.created_at).getTime();

  if (remote.status === "failed" || !remote.resultUrl) {
    // Clothsy refunds failed try-ons, so nothing goes in the ledger.
    await db
      .from("tryons")
      .update({ status: "failed", error: remote.message ?? "Try-on failed", latency_ms: latency, finished_at: finishedAt.toISOString() } as never)
      .eq("id", id)
      .eq("status", "pending");
    console.info("[tryon]", { id, status: "failed", latency });
    return { ...row, status: "failed" as const, error: remote.message ?? "Try-on failed" };
  }

  // Result URLs last 24 h: copy into private storage right away.
  const res = await fetch(remote.resultUrl);
  if (!res.ok) throw new HttpError(502, "Could not download the try-on result", "RESULT_FETCH");
  const webp = await toWatermarkedWebp(Buffer.from(await res.arrayBuffer()));
  const resultPath = `${row.photo_id}/${row.design_id}.webp`;
  const up = await db.storage.from(BUCKETS.results).upload(resultPath, webp, { contentType: "image/webp", upsert: true });
  if (up.error) throw up.error;

  // Conditional update so two concurrent polls can't both charge the ledger.
  const { data: updated } = await db
    .from("tryons")
    .update({ status: "done", result_path: resultPath, latency_ms: latency, finished_at: finishedAt.toISOString() } as never)
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (updated && updated.length > 0 && provider().name === "clothsy") {
    await db.from("credit_ledger").insert({ tryon_id: id, credits: 1, reason: "tryon.success" } as never);
  }
  console.info("[tryon]", { id, status: "done", latency, provider: provider().name });
  return { ...row, status: "done" as const, result_path: resultPath };
}
