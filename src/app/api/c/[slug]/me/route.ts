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
    return json({ consented: false, hasPhoto: false, beforeDone: false, reactions: [], preorders: [], credits, judge: false, usualSize: null }, noStore);

  const db = adminClient();
  const [{ count: photos }, { data: reactions }, { data: preorders }, { count: before }, { data: me }] = await Promise.all([
    db
      .from("photos")
      .select("id", { count: "exact", head: true })
      .eq("shopper_id", shopperId)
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
  ]);
  return json(
    {
      consented: true,
      hasPhoto: (photos ?? 0) > 0,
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
