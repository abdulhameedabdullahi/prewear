import { campaignBySlug } from "@/lib/campaigns";
import { handle, json } from "@/lib/http";
import { currentShopperId } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { creditStatus } from "@/lib/tryon/credit-guard";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** Where is this shopper in the flow? Lets the campaign page resume after a reload. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/c/[slug]/me">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await currentShopperId(campaign.id);
  // Shown in the flow: "Demo credits running low" from CREDITS_LOW_AT, a clear message at the stop.
  const credits = await creditStatus().then(
    (c) => ({ low: c.low, stopped: c.stopped }),
    () => ({ low: false, stopped: false }),
  );
  if (!shopperId)
    return json(
      { consented: false, hasPhoto: false, hasBackPhoto: false, backTryons: [], beforeDone: false, reactions: [], preorders: [], credits, judge: false, usualSize: null },
      noStore,
    );

  const db = adminClient();
  const [{ count: photos }, { data: reactions }, { data: preorders }, { count: before }, { data: me }, { data: backs }] = await Promise.all([
    db
      .from("photos")
      .select("id", { count: "exact", head: true })
      .eq("shopper_id", shopperId)
      .eq("side", "front")
      .is("deleted_at", null),
    // Only after-try-on reactions: the "before" answer is never shown to the shopper again.
    db.from("reactions").select("design_id, choice, colour, size").eq("shopper_id", shopperId).not("choice", "is", null),
    db.from("preorders").select("design_id, amount_ngn, status, paystack_reference").eq("shopper_id", shopperId),
    db
      .from("reactions")
      .select("id", { count: "exact", head: true })
      .eq("shopper_id", shopperId)
      .not("before_at", "is", null),
    db.from("shoppers").select("judge_at, usual_size").eq("id", shopperId).maybeSingle<{ judge_at: string | null; usual_size: string | null }>(),
    // Back views made from their back photos (newest first): shown again after a reload.
    db
      .from("photos")
      .select("id, tryons(id, design_id, status, created_at)")
      .eq("shopper_id", shopperId)
      .eq("side", "back")
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
  ]);
  type BackPhoto = { id: string; tryons: { id: string; design_id: string; status: string; created_at: string }[] };
  const backTryons = new Map<string, { designId: string; tryonId: string; status: string }>();
  for (const p of (backs ?? []) as BackPhoto[])
    for (const t of [...p.tryons].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      if (!backTryons.has(t.design_id)) backTryons.set(t.design_id, { designId: t.design_id, tryonId: t.id, status: t.status });
  return json(
    {
      consented: true,
      hasPhoto: (photos ?? 0) > 0,
      hasBackPhoto: (backs ?? []).length > 0,
      backTryons: [...backTryons.values()],
      beforeDone: (before ?? 0) > 0,
      reactions: reactions ?? [],
      preorders: preorders ?? [],
      credits,
      judge: Boolean(me?.judge_at),
      usualSize: me?.usual_size ?? null,
    },
    noStore,
  );
});
