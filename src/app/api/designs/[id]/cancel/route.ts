import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { refundTransaction } from "@/lib/paystack";
import { audit } from "@/lib/audit";

/** F14: cancel a design and refund every paid deposit on it. */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/designs/[id]/cancel">) => {
  const { id } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  // RLS: only the owner's design can be updated.
  const { data: design } = await supabase
    .from("designs")
    .update({ status: "cancelled" })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (!design) throw new HttpError(404, "Design not found", "NOT_FOUND");

  const { data: paid } = await adminClient()
    .from("preorders")
    .select("id, paystack_reference")
    .eq("design_id", id)
    .eq("status", "paid");

  const results = await Promise.allSettled(
    ((paid ?? []) as { id: string; paystack_reference: string }[]).map(async (p) => {
      await refundTransaction(p.paystack_reference);
      // Marked refunded when Paystack's refund.processed webhook arrives; record the request now.
      await audit(user.id, "refund.requested", "preorder", p.id, { ref: p.paystack_reference });
    }),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  return json({ ok: true, refundsRequested: results.length - failed, refundsFailed: failed });
});
