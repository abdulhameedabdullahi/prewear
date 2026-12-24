import { designerFromRequest } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { refundTransaction } from "@/lib/paystack";
import { audit } from "@/lib/audit";
import { decisionMeta, ownDesign } from "@/lib/design-actions";

/**
 * F14 / DROP: cancel a design and refund every paid deposit on it. Each deposit records its refund
 * request (or the error); Paystack's refund.processed webhook marks it refunded. Safe to repeat:
 * a deposit whose refund was already requested is skipped, and only failed requests are retried.
 */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/designs/[id]/cancel">) => {
  const { id } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  const design = await ownDesign(supabase, id); // RLS: only the owner's design
  const meta = await decisionMeta(design.campaign_id, id, "drop");

  const { error } = await supabase.from("designs").update({ status: "cancelled" }).eq("id", id);
  if (error) throw error;

  const db = adminClient();
  const { data: paid } = await db
    .from("preorders")
    .select("id, amount_ngn, paystack_reference, refund_requested_at, refund_error")
    .eq("design_id", id)
    .eq("status", "paid");
  type P = { id: string; amount_ngn: number; paystack_reference: string; refund_requested_at: string | null; refund_error: string | null };
  const todo = ((paid ?? []) as P[]).filter((p) => !p.refund_requested_at || p.refund_error);

  const results = await Promise.all(
    todo.map(async (p) => {
      const now = new Date().toISOString();
      // The demo's seeded deposits never went through Paystack: there is no money to return.
      if (design.campaigns.is_demo && p.paystack_reference.startsWith("demo_")) {
        await db
          .from("preorders")
          .update({ status: "refunded", refunded_at: now, refund_requested_at: now, refund_error: null } as never)
          .eq("id", p.id);
        return true;
      }
      try {
        await refundTransaction(p.paystack_reference);
        await db.from("preorders").update({ refund_requested_at: now, refund_error: null } as never).eq("id", p.id);
        await audit(user.id, "refund.requested", "preorder", p.id, { ref: p.paystack_reference });
        return true;
      } catch (e) {
        const message = e instanceof Error ? e.message : "Refund request failed";
        await db.from("preorders").update({ refund_error: message } as never).eq("id", p.id);
        return false;
      }
    }),
  );
  const failed = results.filter((ok) => !ok).length;
  await audit(user.id, "design.dropped", "design", id, {
    ...meta,
    deposits: (paid ?? []).length,
    totalNgn: ((paid ?? []) as P[]).reduce((s, p) => s + p.amount_ngn, 0),
    refundsRequested: results.length - failed,
    refundsFailed: failed,
  });
  return json({ ok: true, refundsRequested: results.length - failed, refundsFailed: failed });
});
