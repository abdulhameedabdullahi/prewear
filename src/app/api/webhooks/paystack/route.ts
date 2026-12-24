import { handle, json } from "@/lib/http";
import { verifyTransaction, verifyWebhookSignature } from "@/lib/paystack";
import { adminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

type PaystackEvent = {
  event: string;
  data: { reference?: string; transaction_reference?: string };
};

/**
 * Accept only signed events; confirm with Paystack verify (never trust the browser).
 * Idempotent by reference: every update is conditional on the current status.
 */
export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-paystack-signature"))) {
    return json({ error: "bad signature" }, { status: 401 });
  }
  const event = JSON.parse(raw) as PaystackEvent;
  const db = adminClient();

  if (event.event === "charge.success" && event.data.reference) {
    const ref = event.data.reference;
    const { data: preorder } = await db
      .from("preorders")
      .select("id, amount_ngn")
      .eq("paystack_reference", ref)
      .maybeSingle<{ id: string; amount_ngn: number }>();
    if (!preorder) return json({ ok: true, ignored: "unknown reference" });

    const tx = await verifyTransaction(ref);
    if (tx.status === "success" && tx.amount === preorder.amount_ngn * 100) {
      const { data } = await db
        .from("preorders")
        .update({ status: "paid", paid_at: new Date().toISOString() } as never)
        .eq("id", preorder.id)
        .eq("status", "pending")
        .select("id");
      if (data?.length) await audit("paystack", "payment.paid", "preorder", preorder.id, { ref });
    } else {
      await db.from("preorders").update({ status: "failed" } as never).eq("id", preorder.id).eq("status", "pending");
      await audit("paystack", "payment.failed", "preorder", preorder.id, { ref, status: tx.status });
    }
  }

  if (event.event === "refund.processed") {
    const ref = event.data.transaction_reference ?? event.data.reference;
    if (ref) {
      await db
        .from("preorders")
        .update({ status: "refunded", refunded_at: new Date().toISOString() } as never)
        .eq("paystack_reference", ref)
        .eq("status", "paid");
    }
  }

  if (event.event === "refund.failed") {
    const ref = event.data.transaction_reference ?? event.data.reference;
    if (ref) {
      await db
        .from("preorders")
        .update({ refund_error: "Paystack couldn’t complete the refund" } as never)
        .eq("paystack_reference", ref)
        .eq("status", "paid");
    }
  }

  return json({ ok: true });
});
