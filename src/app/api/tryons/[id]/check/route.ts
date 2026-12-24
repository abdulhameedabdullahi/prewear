import { z } from "zod";
import { handle, json, parseJson } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { isMockJob, logTryon } from "@/lib/tryon/provider";
import { shopperForTryon } from "@/lib/tryon/ownership";
import { markStages, SUSPECT_MESSAGE, type TryonChecks } from "@/lib/tryon/pipeline";
import { decide, FIDELITY, silhouetteDrift, silhouetteOf, type Flag, type Landmark } from "@/lib/tryon/fidelity";
import { poseSchema } from "@/lib/validation/schemas";
import { rateLimit } from "@/lib/rate-limit";

type Row = {
  status: string;
  clothsy_id: string | null;
  checks: TryonChecks | null;
  photos: { storage_path: string; pose: Landmark[] | null };
};

const body = z.object({
  personFound: z.boolean().optional(),
  landmarks: poseSchema.nullable().optional(),
  shown: z.literal(true).optional(),
});

/**
 * The shopper's browser looked at the result before revealing it (MediaPipe, see
 * lib/client/pose.ts): is there a person, and where is their body? Here we turn that into two
 * soft flags, NO_PERSON_IN_RESULT and SILHOUETTE_DRIFT (body proportions against the shopper's
 * own photo), add them to the server's own flags, and decide with lib/tryon/fidelity.ts: hidden
 * if the result is plainly not a try-on, or if two separate checks find it suspect.
 *
 * A hidden result doesn't free a slot in the shopper's cap the way the server's own checks do:
 * anyone can send this request, and a browser report must not be a way to get extra try-ons.
 * Demo sample-model results are shared by every visitor, so one phone's report never hides them.
 *
 * Also records the latency stage "shown" when the result is on screen.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/tryons/[id]/check">) => {
  const { id } = await ctx.params;
  const shopperId = await shopperForTryon(id);
  rateLimit(`tryon-check:${shopperId}`, 30, 60_000);
  const { personFound, landmarks, shown } = await parseJson(req, body);
  if (shown) {
    await markStages(id, { shown: Date.now() });
    return json({ ok: true });
  }
  if (personFound === undefined) return json({ ok: true });

  const db = adminClient();
  const { data: row } = await db
    .from("tryons")
    .select("status, clothsy_id, checks, photos!inner(storage_path, pose)")
    .eq("id", id)
    .maybeSingle<Row>();
  if (!row || row.status !== "done" || row.checks?.browser) return json({ ok: true, status: row?.status ?? null });

  const before = silhouetteOf(row.photos.pose);
  const after = silhouetteOf(landmarks);
  const silhouette = before && after ? silhouetteDrift(before, after) : null;
  const browserFlags: Flag[] = [];
  if (!personFound) browserFlags.push("NO_PERSON_IN_RESULT");
  if (silhouette && silhouette.drift > FIDELITY.maxSilhouetteDrift) browserFlags.push("SILHOUETTE_DRIFT");

  const serverFlags = (row.checks?.result?.reasons ?? []) as Flag[];
  const decision = decide([...serverFlags, ...browserFlags]);
  const checks: TryonChecks = {
    ...(row.checks ?? { version: 1, provider: isMockJob(row.clothsy_id) ? "mock" : "clothsy" }),
    // Landmarks kept (33 points, no image data) so scripts/eval-fidelity.mjs can re-score offline.
    browser: { personFound, at: new Date().toISOString(), silhouette, flags: browserFlags, landmarks: landmarks ?? null },
  };
  const markSuspect = decision.hide && !isMockJob(row.clothsy_id) && !row.photos.storage_path.startsWith("demo/");
  await db
    .from("tryons")
    .update((markSuspect ? { checks, status: "suspect", error: [...decision.hard, ...decision.soft].join(", ") } : { checks }) as never)
    .eq("id", id)
    .eq("status", "done");
  logTryon("browser-check", { id, personFound, drift: silhouette?.drift ?? null, flags: browserFlags, markedSuspect: markSuspect });
  return json({ ok: true, status: markSuspect ? "suspect" : "done", error: markSuspect ? SUSPECT_MESSAGE : null });
});
