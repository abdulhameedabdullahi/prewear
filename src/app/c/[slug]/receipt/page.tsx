import type { Metadata } from "next";
import { Suspense } from "react";
import { adminClient } from "@/lib/supabase/admin";
import { campaignBySlug } from "@/lib/campaigns";
import { currentShopperId } from "@/lib/shopper-session";
import { formatNaira } from "@/lib/format";
import { isPaystackConfigured, verifyTransaction } from "@/lib/paystack";
import { audit } from "@/lib/audit";
import { CheckIcon, MessageIcon } from "@/components/pw/icons";
import { DeletePhotoButton } from "./delete-photo-button";
import { MEASUREMENTS_NOTE, PREVIEW_NOTE, REAL_USE_DEPOSIT, SIMULATED_DEPOSIT, SIMULATED_REFUND } from "@/lib/honesty";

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

const statusCopy: Record<Preorder["status"], { badge: string; tone: string; text: string }> = {
  pending: { badge: "Confirming", tone: "warning", text: "We’re confirming your payment with Paystack…" },
  paid: { badge: "Paid", tone: "success", text: "Deposit received. You’ll hear from the designer when production starts." },
  refunded: { badge: SIMULATED_REFUND, tone: "info", text: `This design wasn’t produced. ${SIMULATED_REFUND}: no real money moved.` },
  failed: { badge: "Not paid", tone: "error", text: "Payment didn’t go through. Nothing was charged." },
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
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <span className="overline text-muted">{campaign.brand_name}</span>
        <h1 className="h2">Your reservation</h1>
      </header>
      {!preorders.length && <p className="body text-muted">We couldn’t find a reservation in this browser.</p>}
      {preorders.map((p) => {
        const s = statusCopy[p.status];
        return (
          <article key={p.id} className="pw-card">
            <div className="pw-card__body gap-3! p-5!">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <h2 className="title">{p.designs.title}</h2>
                  <p className="body-sm text-muted">
                    {[p.colour, p.measurements ? "Custom measurements" : p.size].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className={`pw-badge pw-badge--${s.tone}`}>
                  {p.status === "paid" && <CheckIcon />}
                  {s.badge}
                </span>
              </div>
              <span aria-hidden="true" className="pw-stitch pw-stitch--line" />
              <div className="h4 flex justify-between">
                <span>Deposit paid</span>
                <span>{formatNaira(p.amount_ngn)}</span>
              </div>
              <p className="body-sm">
                <span className="pw-badge pw-badge--info mr-2">Test mode</span>
                {SIMULATED_DEPOSIT}.
              </p>
              <div className="body-sm flex justify-between">
                <span className="text-muted">Balance when it’s made</span>
                <span>{formatNaira(p.designs.price_ngn - p.amount_ngn)}</span>
              </div>
              <p role="status" className="body-sm">
                {s.text}
              </p>
            </div>
          </article>
        );
      })}
      <section className="flex flex-col gap-2">
        <span className="overline text-muted">Deposit terms</span>
        <ul className="body-sm flex list-disc flex-col gap-1 pl-5 text-muted">
          <li>Your deposit is fully refundable if this design isn’t produced.</li>
          <li>The try-on was AI-generated. {PREVIEW_NOTE}</li>
          <li>Measurements: {MEASUREMENTS_NOTE}</li>
          <li>You pay the balance to {campaign.brand_name} when your piece is ready.</li>
          <li>{SIMULATED_DEPOSIT}: payments run in Paystack test mode for this demo.</li>
          <li>{REAL_USE_DEPOSIT}</li>
        </ul>
      </section>
      {designer?.whatsapp_number && (
        <a
          className="pw-btn pw-btn--primary pw-btn--block"
          href={`https://wa.me/${designer.whatsapp_number.replace(/\D/g, "")}`}
        >
          <MessageIcon /> WhatsApp {campaign.brand_name}
        </a>
      )}
      {shopperId && <DeletePhotoButton slug={slug} />}
    </div>
  );
}

export default function ReceiptPage(props: PageProps<"/c/[slug]/receipt">) {
  return (
    <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-4 py-6 pb-10">
      <Suspense
        fallback={
          <p role="status" className="body flex items-center gap-2 text-muted">
            <span className="pw-loader" aria-hidden="true" /> Loading your receipt…
          </p>
        }
      >
        <Receipt {...props} />
      </Suspense>
    </main>
  );
}
