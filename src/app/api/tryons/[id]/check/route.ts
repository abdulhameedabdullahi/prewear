import { z } from "zod";
import { handle, json, parseJson } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { isMockJob, logTryon } from "@/lib/tryon/provider";
import { shopperForTryon } from "@/lib/tryon/ownership";
import { markStages, SUSPECT_MESSAGE, type TryonChecks } from "@/lib/tryon/pipeline";
import { rateLimit } from "@/lib/rate-limit";

type Row = { status: string; clothsy_id: string | null; checks: TryonChecks | null; photos: { storage_path: string } };

/**
 * The shopper's browser looked for a person in the result before revealing it (MediaPipe, see
 * lib/client/pose.ts) and reports what it found. Recorded in tryons.checks.browser.
 *
 * "No person" marks the try-on suspect, so it isn't shown as ready again. It doesn't free a slot
 * in the shopper's cap the way the server's own checks do: anyone can send this request, and a
 * browser report must not be a way to get extra try-ons. Demo sample-model results are shared by
 * every visitor, so one phone's report never hides them.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/tryons/[id]/check">) => {
  const { id } = await ctx.params;
  const shopperId = await shopperForTryon(id);
  rateLimit(`tryon-check:${shopperId}`, 30, 60_000);
  const { personFound, shown } = await parseJson(
    req,
    z.object({ personFound: z.boolean().optional(), shown: z.literal(true).optional() }),
  );
  // Latency stage "shown": the result is on the shopper's screen.
  if (shown) {
    await markStages(id, { shown: Date.now() });
    return json({ ok: true });
  }
  if (personFound === undefined) return json({ ok: true });

  const db = adminClient();
  const { data: row } = await db
    .from("tryons")
    .select("status, clothsy_id, checks, photos!inner(storage_path)")
    .eq("id", id)
    .maybeSingle<Row>();
  if (!row || row.status !== "done" || row.checks?.browser) return json({ ok: true, status: row?.status ?? null });

  const checks: TryonChecks = {
    ...(row.checks ?? { version: 1, provider: isMockJob(row.clothsy_id) ? "mock" : "clothsy" }),
    browser: { personFound, at: new Date().toISOString() },
  };
  const markSuspect = !personFound && !isMockJob(row.clothsy_id) && !row.photos.storage_path.startsWith("demo/");
  await db
    .from("tryons")
    .update((markSuspect ? { checks, status: "suspect", error: "NO_PERSON_IN_RESULT" } : { checks }) as never)
    .eq("id", id)
    .eq("status", "done");
  logTryon("browser-check", { id, personFound, markedSuspect: markSuspect });
  return json({ ok: true, status: markSuspect ? "suspect" : "done", error: markSuspect ? SUSPECT_MESSAGE : null });
});
