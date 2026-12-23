import "server-only";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { logTryon, provider, providerFor, type ImageFile, type TryOnProvider } from "@/lib/tryon/provider";
import { assertCanSpend } from "@/lib/tryon/credit-guard";
import { toWatermarkedWebp } from "@/lib/images";
import { HttpError } from "@/lib/http";
import { sniffImage } from "@/lib/images";
import { checkTryonInputs } from "@/lib/tryon/checks";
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

/** Read a stored image as bytes. The provider gets the bytes, never a link into our storage. */
export async function downloadImage(bucket: string, path: string): Promise<ImageFile> {
  const { data, error } = await adminClient().storage.from(bucket).download(path);
  if (error || !data) throw new HttpError(502, "Could not read a stored image", "STORAGE_READ");
  const bytes = Buffer.from(await data.arrayBuffer());
  const contentType = sniffImage(bytes);
  if (!contentType) throw new HttpError(422, "A stored image is not a JPEG or PNG", "UNSUPPORTED");
  return { bytes, contentType };
}

/** Every garment image in a campaign, for comparing a new shopper photo against. */
export async function campaignGarments(campaignId: string): Promise<ImageFile[]> {
  const { data } = await adminClient()
    .from("designs")
    .select("garment_image_path")
    .eq("campaign_id", campaignId)
    .not("garment_image_path", "is", null);
  const paths = ((data ?? []) as { garment_image_path: string }[]).map((d) => d.garment_image_path);
  return Promise.all(paths.map((path) => downloadImage(BUCKETS.garments, path)));
}

/** Per request: download and upload the shopper's photo at most once, however many designs. */
type Shared = { person(): Promise<ImageFile>; personImageId(p: TryOnProvider): Promise<string> };

function shared(photo: Photo): Shared {
  let person: Promise<ImageFile> | undefined;
  let personImageId: Promise<string> | undefined;
  const get = () => (person ??= downloadImage(BUCKETS.photos, photo.storage_path));
  return {
    person: get,
    personImageId: (p) => (personImageId ??= get().then((img) => p.upload(img, "person"))),
  };
}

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

async function startOne(campaign: Campaign, design: Design, photo: Photo, ctx: Shared, p: TryOnProvider): Promise<TryOnRow> {
  const db = adminClient();

  // F11 cache: never re-run a finished (or running) pair.
  const cached = await findCached(photo.sha256, design.id);
  if (cached) return cached;

  if (!design.garment_image_path) throw new HttpError(409, "Design has no garment image", "NO_GARMENT");

  // Check the exact bytes the provider would get. A failure here costs nothing: no row, no credit.
  const [person, garment] = await Promise.all([ctx.person(), downloadImage(BUCKETS.garments, design.garment_image_path)]);
  const inputs = await checkTryonInputs(person.bytes, garment.bytes);
  const stop = inputs.failures.find((f) => f.severity === "block");
  if (stop) {
    logTryon("refused", { designId: design.id, code: stop.code, metrics: inputs.metrics });
    throw new HttpError(422, stop.message, stop.code);
  }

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
    const [personImageId, garmentImageId] = await Promise.all([ctx.personImageId(p), p.upload(garment, "garment")]);
    const created = await p.create({ personImageId, garmentImageId, title: design.title, idempotencyKey: row.id });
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
  const p = provider();
  // The mock returns the garment as the "result": in production that would look like a broken
  // try-on, so only the seeded demo may use it there.
  if (p.name === "mock" && process.env.NODE_ENV === "production" && !campaign.is_demo) {
    logTryon("refused", { reason: "MOCK_IN_PRODUCTION", campaignId: campaign.id });
    throw new HttpError(503, "Live try-ons aren’t switched on yet. Please try again later.", "MOCK_IN_PRODUCTION");
  }
  const ctx = shared(photo);
  const results = await Promise.allSettled(designs.map((d) => startOne(campaign, d, photo, ctx, p)));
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

  const p = providerFor(row.clothsy_id);
  const remote = await p.retrieve(row.clothsy_id);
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
    logTryon("finished", { id, provider: p.name, status: "failed", latency });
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
  if (updated && updated.length > 0 && p.name === "clothsy") {
    await db.from("credit_ledger").insert({ tryon_id: id, credits: 1, reason: "tryon.success" } as never);
  }
  logTryon("finished", { id, provider: p.name, status: "done", latency });
  return { ...row, status: "done" as const, result_path: resultPath };
}
