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
      { consented: false, hasPhoto: false, hasBackPhoto: false, frontTryons: [], backTryons: [], beforeDone: false, reactions: [], preorders: [], credits, judge: false, usualSize: null },
      noStore,
    );

  const db = adminClient();
  const [{ data: fronts }, { data: reactions }, { data: preorders }, { count: before }, { data: me }, { data: backs }] = await Promise.all([
    // Try-ons made from their front photo: shown again after a reload. None is started here: the
    // shopper starts each one by choosing a design.
    db
      .from("photos")
      .select("id, tryons(id, design_id, status, created_at)")
      .eq("shopper_id", shopperId)
      .eq("side", "front")
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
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
  type PhotoTryons = { id: string; tryons: { id: string; design_id: string; status: string; created_at: string }[] };
  /** The newest try-on per design, across photos given newest first. */
  const latestPerDesign = (photos: PhotoTryons[]) => {
    const out = new Map<string, { designId: string; tryonId: string; status: string }>();
    for (const p of photos)
      for (const t of [...p.tryons].sort((a, b) => b.created_at.localeCompare(a.created_at)))
        if (!out.has(t.design_id)) out.set(t.design_id, { designId: t.design_id, tryonId: t.id, status: t.status });
    return [...out.values()];
  };
  return json(
    {
      consented: true,
      hasPhoto: (fronts ?? []).length > 0,
      hasBackPhoto: (backs ?? []).length > 0,
      // Only the current front photo's try-ons: an older photo's results aren't this photo's.
      frontTryons: latestPerDesign(((fronts ?? []) as PhotoTryons[]).slice(0, 1)),
      backTryons: latestPerDesign((backs ?? []) as PhotoTryons[]),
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
