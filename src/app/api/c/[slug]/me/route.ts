import { campaignBySlug } from "@/lib/campaigns";
import { handle, json } from "@/lib/http";
import { currentShopperId } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";

const noStore = { headers: { "Cache-Control": "no-store" } };

/** Where is this shopper in the flow? Lets the campaign page resume after a reload. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/c/[slug]/me">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug);
  const shopperId = await currentShopperId(campaign.id);
  if (!shopperId)
    return json({ consented: false, hasPhoto: false, beforeDone: false, reactions: [], preorders: [] }, noStore);

  const db = adminClient();
  const [{ count: photos }, { data: reactions }, { data: preorders }, { count: before }] = await Promise.all([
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
  ]);
  return json(
    {
      consented: true,
      hasPhoto: (photos ?? 0) > 0,
      beforeDone: (before ?? 0) > 0,
      reactions: reactions ?? [],
      preorders: preorders ?? [],
    },
    noStore,
  );
});
