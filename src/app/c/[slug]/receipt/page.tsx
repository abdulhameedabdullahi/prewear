import type { Metadata } from "next";
import { Suspense } from "react";
import { adminClient } from "@/lib/supabase/admin";
import { campaignBySlug } from "@/lib/campaigns";
import { currentShopperId } from "@/lib/shopper-session";
import { formatNaira } from "@/lib/format";
import { isPaystackConfigured, verifyTransaction } from "@/lib/paystack";
import { audit } from "@/lib/audit";
import { DeletePhotoButton } from "./delete-photo-button";

export const metadata: Metadata = { title: "Your pre-order" };

type Preorder = {
  id: string;
  amount_ngn: number;
  status: "pending" | "paid" | "refunded" | "failed";
  colour: string | null;
  size: string | null;
  measurements: object | null;
  designs: { title: string; price_ngn: number; status: string };
};

const statusCopy: Record<Preorder["status"], string> = {
  pending: "We're confirming your payment with Paystack…",
  paid: "Deposit received. You'll hear from the designer when production starts.",
  refunded: "This design was not produced. Your deposit has been refunded.",
  failed: "The payment didn't go through. You have not been charged.",
};

async function Receipt({ params, searchParams }: PageProps<"/c/[slug]/receipt">) {
  const { slug } = await params;
  const ref = (await searchParams).ref;
  const campaign = await campaignBySlug(slug);
  const shopperId = await currentShopperId(campaign.id);
  const db = adminClient();

  const query = db
    .from("preorders")
    .select("id, amount_ngn, status, colour, size, measurements, paystack_reference, designs!inner(title, price_ngn, status)")
    .eq("shopper_id", shopperId ?? "00000000-0000-0000-0000-000000000000");
  const { data } = typeof ref === "string" ? await query.eq("paystack_reference", ref) : await query;
  const preorders = (data ?? []) as unknown as (Preorder & { paystack_reference: string })[];

  // If the webhook hasn't landed yet, confirm server-side with Paystack verify (never the browser's word).
  for (const p of preorders) {
    if (p.status === "pending" && isPaystackConfigured()) {
      const tx = await verifyTransaction(p.paystack_reference).catch(() => null);
      if (tx?.status === "success" && tx.amount === p.amount_ngn * 100) {
        const { data: updated } = await db
          .from("preorders")
          .update({ status: "paid", paid_at: new Date().toISOString() } as never)
          .eq("id", p.id)
          .eq("status", "pending")
          .select("id");
        if (updated?.length) await audit("paystack.verify", "payment.paid", "preorder", p.id, { ref: p.paystack_reference });
        p.status = "paid";
      }
    }
  }

  const { data: designer } = await db
    .from("designers")
    .select("whatsapp_number")
    .eq("id", campaign.designer_id)
    .maybeSingle<{ whatsapp_number: string | null }>();

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Your pre-order with {campaign.brand_name}</h1>
      {!preorders.length && <p className="text-muted">No pre-orders found in this browser.</p>}
      {preorders.map((p) => (
        <article key={p.id} className="card flex flex-col gap-1">
          <h2 className="font-semibold">{p.designs.title}</h2>
          <p className="text-sm text-muted">
            {[p.colour, p.measurements ? "Custom measurements" : p.size].filter(Boolean).join(" · ")}
          </p>
          <p>
            Deposit {formatNaira(p.amount_ngn)} of {formatNaira(p.designs.price_ngn)}
          </p>
          <p role="status" className="text-sm font-medium">
            {statusCopy[p.status]}
          </p>
        </article>
      ))}
      <section className="card text-sm">
        <h2 className="font-semibold">Deposit terms</h2>
        <ul className="mt-2 list-disc pl-5 text-muted">
          <li>Your deposit is fully refundable if this design does not go into production.</li>
          <li>The try-on was an AI-generated preview of the style, not the exact fit or fabric.</li>
          <li>The balance is paid to {campaign.brand_name} when your piece is ready.</li>
          <li>Payments run in Paystack test mode for this demo. No real money moves.</li>
        </ul>
      </section>
      {designer?.whatsapp_number && (
        <a className="btn-primary" href={`https://wa.me/${designer.whatsapp_number.replace(/\D/g, "")}`}>
          WhatsApp {campaign.brand_name}
        </a>
      )}
      {shopperId && <DeletePhotoButton slug={slug} />}
    </div>
  );
}

export default function ReceiptPage(props: PageProps<"/c/[slug]/receipt">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-6">
      <Suspense fallback={<p className="text-muted">Loading your receipt…</p>}>
        <Receipt {...props} />
      </Suspense>
    </main>
  );
}
