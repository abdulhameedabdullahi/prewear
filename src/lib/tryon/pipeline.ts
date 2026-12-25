import "server-only";
import { tryonTitle, type Audience } from "@/lib/audience";
import { after } from "next/server";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";
import { logTryon, provider, providerNamed, type ImageFile, type ProviderStatus, type TryOnProvider } from "@/lib/tryon/provider";
import { assertCanSpend } from "@/lib/tryon/credit-guard";
import { toWatermarkedWebp } from "@/lib/images";
import { HttpError } from "@/lib/http";
import { sniffImage } from "@/lib/images";
import { checkTryonInputs, verifyResult, type Metrics, type ResultReport } from "@/lib/tryon/checks";
import type { ProviderName } from "@/lib/tryon/provider";
import type { Campaign, Design } from "@/lib/campaigns";
import {
  CLOTHSY_STARTS_PER_MINUTE,
  DEFAULT_RETRY_AFTER_SECONDS,
  MAX_START_ATTEMPTS,
  START_BATCH,
  START_WINDOW_MS,
  STALE_CLAIM_SECONDS,
  queueEtaSeconds,
  mockReady,
  retryDelayMs,
} from "@/lib/tryon/queue";
import { codeOf, GARMENT_REJECTED_MESSAGE, planFor, TRY_AGAIN_SHORTLY } from "@/lib/tryon/errors";
import type { Stage, Timings } from "@/lib/tryon/latency";
import type { Landmark } from "@/lib/tryon/fidelity";
import { hexDistance, informativeHash, PHOTO_CACHE_MAX_DISTANCE } from "@/lib/tryon/caps";

export type TryOnRow = {
  id: string;
  photo_id: string;
  photo_hash: string;
  design_id: string;
  clothsy_id: string | null;
  status: "queued" | "pending" | "done" | "failed" | "suspect";
  result_path: string | null;
  error: string | null;
  error_code: string | null;
  latency_ms: number | null;
  checks: TryonChecks | null;
  idempotency_key: string | null;
  /** A back view: the shopper's back photo with the garment's back photo. */
  side: "front" | "back";
  attempts: number;
  queued_at: string | null;
  timings: Timings;
  created_at: string;
};

/** tryons.checks: what we measured going in, coming out, and what the shopper's browser saw. */
export type TryonChecks = {
  version: 1;
  provider: ProviderName;
  input?: Metrics;
  result?: ResultReport;
  /** What the shopper's browser found in the result: a person, and how far the body shape drifted. */
  browser?: {
    personFound: boolean;
    at: string;
    silhouette?: { drift: number; parts: Record<string, number> } | null;
    flags?: string[];
    landmarks?: Landmark[] | null;
  };
};

export { SUSPECT_MESSAGE } from "@/lib/tryon/messages";

type Photo = {
  id: string;
  shopper_id: string;
  storage_path: string;
  sha256: string;
  side?: "front" | "back";
  dhash?: string | null;
  timings?: Timings | null;
};

/** Who is asking: for the per-IP cap and judge mode (lib/tryon/caps.ts). */
export type StartContext = { ipHash: string | null; judge: boolean };

/**
 * The same shopper uploaded a near-identical photo before (a re-take in the same pose, or the
 * same picture re-saved): reuse that try-on instead of paying for another. Only the shopper's
 * own photos are searched, never anyone else's.
 */
async function findNearDuplicate(photo: Photo, designId: string) {
  if (!photo.dhash || !informativeHash(photo.dhash)) return null;
  const db = adminClient();
  const { data: mine } = await db
    .from("photos")
    .select("sha256, dhash")
    .eq("shopper_id", photo.shopper_id)
    .eq("side", photo.side ?? "front")
    .is("deleted_at", null)
    .neq("id", photo.id)
    .not("dhash", "is", null);
  const close = ((mine ?? []) as { sha256: string; dhash: string }[])
    .filter((p) => informativeHash(p.dhash) && hexDistance(p.dhash, photo.dhash!) <= PHOTO_CACHE_MAX_DISTANCE)
    .map((p) => p.sha256);
  if (!close.length) return null;
  const { data } = await db
    .from("tryons")
    .select("id, status")
    .in("photo_hash", close)
    .eq("design_id", designId)
    .in("status", ["queued", "pending", "done"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; status: TryOnRow["status"] }>();
  return data;
}

/** Clothsy keeps uploaded images for 24 hours; reuse an id for a little less than that. */
const IMAGE_ID_TTL_MS = 23 * 3_600_000;

/** Read a stored image as bytes. The provider gets the bytes, never a link into our storage. */
export async function downloadImage(bucket: string, path: string): Promise<ImageFile> {
  const { data, error } = await adminClient().storage.from(bucket).download(path);
  if (error || !data) throw new HttpError(502, "Could not read a stored image", "STORAGE_READ");
  const bytes = Buffer.from(await data.arrayBuffer());
  const contentType = sniffImage(bytes);
  if (!contentType) throw new HttpError(422, "A stored image is not a JPEG or PNG", "UNSUPPORTED");
  return { bytes, contentType };
}

/** Every garment image in a campaign, front and back, for comparing a new shopper photo against. */
export async function campaignGarments(campaignId: string): Promise<ImageFile[]> {
  const { data } = await adminClient()
    .from("designs")
    .select("garment_image_path, back_image_path")
    .eq("campaign_id", campaignId)
    .not("garment_image_path", "is", null);
  const paths = ((data ?? []) as { garment_image_path: string; back_image_path: string | null }[]).flatMap((d) =>
    d.back_image_path ? [d.garment_image_path, d.back_image_path] : [d.garment_image_path],
  );
  return Promise.all(paths.map((path) => downloadImage(BUCKETS.garments, path)));
}

/** Record when stages happened (epoch ms). A stage already recorded keeps its first time. */
export async function markStages(id: string, stages: Partial<Record<Stage, number>>) {
  const { error } = await adminClient().rpc("tryon_mark", { tryon: id, patch: stages } as never);
  if (error) console.error("[tryon] timing", error.message);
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

type Enqueued = { designId: string; tryonId: string | null; status: TryOnRow["status"]; error?: string; code?: string };

/**
 * Check one design's inputs and put it in the start queue. Nothing reaches Clothsy here: the queue
 * starts it (pumpQueue) within the per-minute limit.
 */
async function enqueueOne(
  campaign: Campaign,
  design: Design & { tryon_blocked_reason?: string | null },
  photo: Photo,
  person: () => Promise<ImageFile>,
  clickId: string,
  p: TryOnProvider,
  who: StartContext,
  serial: <T>(fn: () => Promise<T>) => Promise<T>,
): Promise<Enqueued> {
  const db = adminClient();

  // F11 cache: never re-run a finished, running or queued pair, nor a near-identical photo of
  // the same shopper.
  const [exact, near] = await Promise.all([findCached(photo.sha256, design.id), findNearDuplicate(photo, design.id)]);
  const cached = exact ?? near;
  if (cached) return { designId: design.id, tryonId: cached.id, status: cached.status };

  if (design.tryon_blocked_reason) {
    return { designId: design.id, tryonId: null, status: "failed", error: GARMENT_REJECTED_MESSAGE, code: "GARMENT_REJECTED" };
  }
  // A back view pairs the shopper's back photo with the garment's back photo: never the front.
  const back = photo.side === "back";
  const garmentPath = back ? design.back_image_path : design.garment_image_path;
  if (!garmentPath) {
    throw back
      ? new HttpError(409, "This design has no back photo, so there’s no back view.", "NO_BACK_IMAGE")
      : new HttpError(409, "Design has no garment image", "NO_GARMENT");
  }

  // Check the exact bytes the provider would get. A failure here costs nothing: no row, no credit.
  const [personImg, garment] = await Promise.all([person(), downloadImage(BUCKETS.garments, garmentPath)]);
  const inputs = await checkTryonInputs(personImg.bytes, garment.bytes);
  const stop = inputs.failures.find((f) => f.severity === "block");
  if (stop) {
    logTryon("refused", { designId: design.id, code: stop.code, metrics: inputs.metrics });
    throw new HttpError(422, stop.message, stop.code);
  }

  // Cap check and insert one design at a time (see startTryons), so each check counts the rows
  // queued just before it.
  const { row, error } = await serial(async () => {
    await assertCanSpend({
      shopperId: photo.shopper_id,
      campaignId: campaign.id,
      campaignCap: campaign.tryon_cap,
      designId: design.id,
      ipHash: who.ipHash,
      judge: who.judge,
    });

    const now = Date.now();
    const { data: row, error } = await db
      .from("tryons")
      .insert({
        photo_id: photo.id,
        photo_hash: photo.sha256,
        design_id: design.id,
        side: back ? "back" : "front",
        status: "queued",
        queued_at: new Date(now).toISOString(),
        // One key per shopper click, design and side, kept on the row and sent on every retry, so
        // Clothsy never starts (or charges for) the same try-on twice. 8–128 chars of [A-Za-z0-9_-].
        idempotency_key: `${clickId}_${design.id.slice(0, 8)}${back ? "_back" : ""}`,
        timings: { ...(photo.timings ?? {}), checked: now },
        ip_hash: who.ipHash,
        judge: who.judge,
        checks: { version: 1, provider: p.name, input: inputs.metrics } satisfies TryonChecks,
      } as never)
      .select("id, status")
      .single<{ id: string; status: TryOnRow["status"] }>();
    return { row, error };
  });
  if (error || !row) {
    // Unique (photo_hash, design_id) race: someone else just queued it.
    const again = await findCached(photo.sha256, design.id);
    if (again) return { designId: design.id, tryonId: again.id, status: again.status };
    throw error;
  }
  return { designId: design.id, tryonId: row.id, status: row.status };
}

/** Queue try-ons for every design, then start as many as the limit allows. One design's failure never blocks the others. */
export async function startTryons(campaign: Campaign, designs: Design[], photo: Photo, clickId: string, who: StartContext) {
  const p = provider();
  // The mock returns the garment as the "result": in production that would look like a broken
  // try-on, so only the seeded demo may use it there.
  if (p.name === "mock" && process.env.NODE_ENV === "production" && !campaign.is_demo) {
    logTryon("refused", { reason: "MOCK_IN_PRODUCTION", campaignId: campaign.id });
    throw new HttpError(503, "Live try-ons aren’t switched on yet. Please try again later.", "MOCK_IN_PRODUCTION");
  }
  let person: Promise<ImageFile> | undefined;
  const getPerson = () => (person ??= downloadImage(BUCKETS.photos, photo.storage_path));
  // Designs are checked in parallel, but their cap check and insert run one at a time: each cap
  // check then sees the try-ons queued just before it, so a single click can't overshoot a cap.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };
  const results = await Promise.allSettled(designs.map((d) => enqueueOne(campaign, d, photo, getPerson, clickId, p, who, serial)));
  // Start what the limit allows once the response has gone (next/server after()): the shopper
  // sees "queued" at once, and every poll moves the queue too, so nothing waits on this.
  after(pumpQueue);
  return results.map((r, i): Enqueued =>
    r.status === "fulfilled"
      ? r.value
      : {
          designId: designs[i].id,
          tryonId: null,
          status: "failed",
          error: r.reason instanceof HttpError ? r.reason.message : "Try-on could not start",
          code: r.reason instanceof HttpError ? r.reason.code : undefined,
        },
  );
}

/**
 * Start queued try-ons, never more than CLOTHSY_STARTS_PER_MINUTE in a rolling minute. Called on
 * every start request and every poll, so the queue moves while any shopper is waiting. The claim
 * is a locked database function: concurrent requests share the one limit.
 */
export async function pumpQueue() {
  const { data, error } = await adminClient().rpc("claim_tryon_starts", {
    max_per_minute: CLOTHSY_STARTS_PER_MINUTE,
    batch: START_BATCH,
    stale_seconds: STALE_CLAIM_SECONDS,
  } as never);
  if (error) {
    console.error("[tryon] queue claim", error.message);
    return;
  }
  const ids = ((data ?? []) as (string | { claim_tryon_starts: string })[]).map((x) => (typeof x === "string" ? x : x.claim_tryon_starts));
  await Promise.all(ids.map((id) => startClaimed(id).catch((e) => console.error("[tryon] start", id, e))));
}

/**
 * The provider's image id for a stored image, uploading it only if we have no fresh one. `back`
 * uses the design's back-image columns (clothsy_back_image_id/at).
 */
async function imageId(
  p: TryOnProvider,
  table: "photos" | "designs",
  row: { id: string; clothsy_image_id?: string | null; clothsy_image_at?: string | null },
  load: () => Promise<ImageFile>,
  kind: "person" | "garment",
  back = false,
) {
  const fresh = row.clothsy_image_at && Date.now() - new Date(row.clothsy_image_at).getTime() < IMAGE_ID_TTL_MS;
  if (p.name === "clothsy" && row.clothsy_image_id && fresh) return row.clothsy_image_id;
  const id = await p.upload(await load(), kind);
  if (p.name === "clothsy") {
    const at = new Date().toISOString();
    await adminClient()
      .from(table)
      .update((back ? { clothsy_back_image_id: id, clothsy_back_image_at: at } : { clothsy_image_id: id, clothsy_image_at: at }) as never)
      .eq("id", row.id);
  }
  return id;
}

/** Start one claimed try-on at the provider, and handle every error code (lib/tryon/errors.ts). */
async function startClaimed(id: string) {
  const db = adminClient();
  const { data: row } = await db
    .from("tryons")
    .select(
      "*, photos!inner(id, storage_path, deleted_at, clothsy_image_id, clothsy_image_at), designs!inner(id, title, audience, colourways, garment_image_path, clothsy_image_id, clothsy_image_at, back_image_path, clothsy_back_image_id, clothsy_back_image_at)",
    )
    .eq("id", id)
    .eq("status", "queued")
    .maybeSingle();
  if (!row) return;
  type Joined = TryOnRow & {
    photos: { id: string; storage_path: string; deleted_at: string | null; clothsy_image_id: string | null; clothsy_image_at: string | null };
    designs: {
      id: string;
      title: string;
      audience: Audience;
      colourways: string[];
      garment_image_path: string;
      clothsy_image_id: string | null;
      clothsy_image_at: string | null;
      back_image_path: string | null;
      clothsy_back_image_id: string | null;
      clothsy_back_image_at: string | null;
    };
  };
  const t = row as unknown as Joined;
  const fail = (message: string, code: string) =>
    db
      .from("tryons")
      .update({ status: "failed", error: message, error_code: code, claimed_at: null, finished_at: new Date().toISOString() } as never)
      .eq("id", id)
      .eq("status", "queued");
  if (t.photos.deleted_at) return void (await fail("Your photo was deleted.", "PHOTO_DELETED"));
  const back = t.side === "back";
  const garmentPath = back ? t.designs.back_image_path : t.designs.garment_image_path;
  if (!garmentPath) return void (await fail("The designer removed the back photo of this design.", "NO_BACK_IMAGE"));
  // The back image has its own Clothsy id, kept in its own columns.
  const garmentRow = back
    ? { id: t.designs.id, clothsy_image_id: t.designs.clothsy_back_image_id, clothsy_image_at: t.designs.clothsy_back_image_at }
    : t.designs;

  const p = providerNamed(t.checks?.provider ?? provider().name);
  try {
    const [personImageId, garmentImageId] = await Promise.all([
      imageId(p, "photos", t.photos, () => downloadImage(BUCKETS.photos, t.photos.storage_path), "person"),
      imageId(p, "designs", garmentRow, () => downloadImage(BUCKETS.garments, garmentPath), "garment", back),
    ]);
    await markStages(id, { requested: Date.now() });
    // "Men's senator suit, forest green": the audience and the sample's colour help placement.
    const title = `${tryonTitle(t.designs.title, t.designs.audience, t.designs.colourways[0])}${back ? ", back view" : ""}`;
    const created = await p.create({ personImageId, garmentImageId, title, idempotencyKey: t.idempotency_key ?? t.id });
    await db
      .from("tryons")
      .update({ status: "pending", clothsy_id: created.id, claimed_at: null } as never)
      .eq("id", id)
      .eq("status", "queued");
    await markStages(id, { accepted: Date.now() });
  } catch (err) {
    const code = codeOf(err);
    const plan = planFor(code);
    logTryon("start-error", { id, code, action: plan.action, attempt: t.attempts });
    if (plan.action === "requeue") {
      const after = (err as { retryAfter?: number }).retryAfter ?? DEFAULT_RETRY_AFTER_SECONDS;
      // A rate-limit refusal isn't a real attempt: give it back.
      await db
        .from("tryons")
        .update({ claimed_at: null, attempts: Math.max(0, t.attempts - 1), not_before: new Date(Date.now() + after * 1000).toISOString() } as never)
        .eq("id", id);
    } else if (plan.action === "retry") {
      if (code === "INVALID_IMAGE_ID") {
        // The cached upload expired at Clothsy: upload again next time.
        await db.from("photos").update({ clothsy_image_id: null } as never).eq("id", t.photos.id);
        await db
          .from("designs")
          .update((back ? { clothsy_back_image_id: null } : { clothsy_image_id: null }) as never)
          .eq("id", t.designs.id);
      }
      if (t.attempts >= MAX_START_ATTEMPTS) await fail(TRY_AGAIN_SHORTLY, code);
      else
        await db
          .from("tryons")
          .update({ claimed_at: null, not_before: new Date(Date.now() + retryDelayMs(t.attempts)).toISOString() } as never)
          .eq("id", id);
    } else if (plan.action === "hide_design" && back) {
      // The back image was refused: this back view fails, and the front stays available.
      await db.from("designs").update({ clothsy_back_image_id: null } as never).eq("id", t.designs.id);
      await fail("This design’s back photo couldn’t be used for a try-on.", code);
    } else if (plan.action === "hide_design") {
      // The garment image itself was refused: stop trying it for everyone, and tell the designer.
      await db.from("designs").update({ tryon_blocked_reason: code, clothsy_image_id: null } as never).eq("id", t.designs.id);
      await db
        .from("tryons")
        .update({ status: "failed", error: plan.message, error_code: code, claimed_at: null, finished_at: new Date().toISOString() } as never)
        .eq("design_id", t.designs.id)
        .eq("status", "queued");
    } else {
      await fail(plan.message, code);
    }
  }
}

/** Where a queued try-on stands: how many are ahead and about how long until it starts. */
export async function queueInfo(row: Pick<TryOnRow, "status" | "queued_at">) {
  if (row.status !== "queued" || !row.queued_at) return null;
  const db = adminClient();
  const since = new Date(Date.now() - START_WINDOW_MS).toISOString();
  const [{ count: ahead }, { data: starts }] = await Promise.all([
    db.from("tryons").select("id", { count: "exact", head: true }).eq("status", "queued").lt("queued_at", row.queued_at),
    db.from("tryon_starts").select("at").gt("at", since),
  ]);
  const position = ahead ?? 0;
  const recent = ((starts ?? []) as { at: string }[]).map((s) => new Date(s.at).getTime());
  return { position, etaSeconds: queueEtaSeconds(position, recent, Date.now()) };
}

/**
 * The garment and the shopper photo a result is compared with. Either may be gone (photo deleted
 * meanwhile): the comparison is then skipped, not failed.
 */
async function referenceImages(row: TryOnRow): Promise<{ garment?: Buffer; person?: Buffer; personPose?: Landmark[] | null }> {
  const db = adminClient();
  const [{ data: photo }, { data: design }] = await Promise.all([
    db
      .from("photos")
      .select("storage_path, pose")
      .eq("id", row.photo_id)
      .is("deleted_at", null)
      .maybeSingle<{ storage_path: string; pose: Landmark[] | null }>(),
    db
      .from("designs")
      .select("garment_image_path, back_image_path")
      .eq("id", row.design_id)
      .maybeSingle<{ garment_image_path: string | null; back_image_path: string | null }>(),
  ]);
  const read = (bucket: string, path?: string | null) =>
    path ? downloadImage(bucket, path).then((img) => img.bytes, () => undefined) : Promise.resolve(undefined);
  // A back view is checked against the garment's back photo.
  const garmentPath = row.side === "back" ? design?.back_image_path : design?.garment_image_path;
  const [person, garment] = await Promise.all([read(BUCKETS.photos, photo?.storage_path), read(BUCKETS.garments, garmentPath)]);
  return { person, garment, personPose: photo?.pose ?? null };
}

/**
 * The mock's answer, worked out from the row: pending until MOCK_TRYON_MS after it was started,
 * then the design's garment image as the "result". The mock's own jobs live in server memory,
 * which doesn't survive on Vercel (the poll often reaches another server instance than the
 * start, which knows nothing of the job), so they are never relied on.
 */
async function mockRetrieve(row: TryOnRow): Promise<ProviderStatus> {
  const startedAt = row.timings?.accepted ?? row.timings?.requested ?? new Date(row.created_at).getTime();
  if (!mockReady(startedAt, Date.now())) return { status: "pending", resultUrl: null };
  const { data: design } = await adminClient()
    .from("designs")
    .select("garment_image_path, back_image_path")
    .eq("id", row.design_id)
    .maybeSingle<{ garment_image_path: string | null; back_image_path: string | null }>();
  const path = row.side === "back" ? design?.back_image_path : design?.garment_image_path;
  if (!path) return { status: "failed", resultUrl: null, message: "Mock try-on: the design has no garment image" };
  const garment = await downloadImage(BUCKETS.garments, path);
  return { status: "success", resultUrl: `data:${garment.contentType};base64,${garment.bytes.toString("base64")}` };
}

/** Poll once. Moves the queue, and only talks to the provider while the row is pending there. */
export async function refreshTryon(id: string) {
  const db = adminClient();
  after(pumpQueue);
  const { data: row } = await db.from("tryons").select("*").eq("id", id).maybeSingle<TryOnRow>();
  if (!row) throw new HttpError(404, "Try-on not found", "NOT_FOUND");
  if (row.status !== "pending" || !row.clothsy_id) return row;

  const p = providerNamed(row.clothsy_id.startsWith("mock_") ? "mock" : "clothsy");
  const polledAt = Date.now();
  if (!row.timings?.first_poll) await markStages(id, { first_poll: polledAt });
  const remote = p.name === "mock" ? await mockRetrieve(row) : await p.retrieve(row.clothsy_id);
  if (remote.status === "pending") return row;
  await markStages(id, { ready: polledAt });

  const finishedAt = new Date();
  const latency = finishedAt.getTime() - new Date(row.created_at).getTime();

  if (remote.status === "failed" || !remote.resultUrl) {
    // Clothsy refunds failed try-ons, so nothing goes in the ledger.
    const plan = planFor("TRYON_FAILED");
    await db
      .from("tryons")
      .update({ status: "failed", error: plan.message, error_code: "TRYON_FAILED", latency_ms: latency, finished_at: finishedAt.toISOString() } as never)
      .eq("id", id)
      .eq("status", "pending");
    logTryon("finished", { id, provider: p.name, status: "failed", latency, message: remote.message ?? null });
    return { ...row, status: "failed" as const, error: plan.message };
  }

  // Result URLs last 24 h: copy into private storage right away.
  const res = await fetch(remote.resultUrl);
  if (!res.ok) throw new HttpError(502, "Could not download the try-on result", "RESULT_FETCH");
  const raw = Buffer.from(await res.arrayBuffer());
  await markStages(id, { downloaded: Date.now() });

  // "success" from the API isn't proof: check the bytes as received before anyone sees them.
  // The mock returns the garment by design, so its report is kept but never marks it suspect
  // (every mock result is labelled MOCK PREVIEW instead).
  const report = await verifyResult(raw, await referenceImages(row));
  const status = report.ok || p.name === "mock" ? ("done" as const) : ("suspect" as const);

  // Stored even when suspect, so the admin page can show what went wrong. Never shown to the shopper.
  const webp = await toWatermarkedWebp(raw);
  const resultPath = `${row.photo_id}/${row.design_id}.webp`;
  const up = await db.storage.from(BUCKETS.results).upload(resultPath, webp, { contentType: "image/webp", upsert: true });
  if (up.error) throw up.error;

  const checks: TryonChecks = { ...(row.checks ?? { version: 1, provider: p.name }), result: report };
  // Conditional update so two concurrent polls can't both charge the ledger.
  const { data: updated } = await db
    .from("tryons")
    .update({
      status,
      result_path: resultPath,
      error: status === "suspect" ? report.reasons.join(", ") : null,
      checks,
      latency_ms: latency,
      finished_at: finishedAt.toISOString(),
    } as never)
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  await markStages(id, { post_checked: Date.now() });
  if (updated && updated.length > 0 && p.name === "clothsy") {
    // Clothsy charged either way. "tryon.suspect" still counts towards the campaign and global
    // limits, but not the shopper's own cap (see credit-guard): a bad result isn't their fault.
    await db
      .from("credit_ledger")
      .insert({ tryon_id: id, credits: 1, reason: status === "suspect" ? "tryon.suspect" : "tryon.success" } as never);
  }
  logTryon("finished", {
    id,
    provider: p.name,
    status,
    latency,
    reasons: report.reasons,
    distanceToGarment: report.distanceToGarment,
    distanceToPerson: report.distanceToPerson,
    aiLabel: report.aiLabel.found,
  });
  return { ...row, status, result_path: resultPath, error: status === "suspect" ? report.reasons.join(", ") : null, checks };
}
