import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireDesigner } from "@/lib/auth";
import { buildReport } from "@/lib/report-data";
import { PRICE_RECHECK, cashGap } from "@/lib/report";
import { formatNaira } from "@/lib/format";
import { PrintButton } from "./print-button";
import { PieceTable } from "@/components/pw/piece-table";

export const metadata: Metadata = { title: "Production sheet" };

type Order = {
  id: string;
  design_id: string;
  quantity: number;
  amount_ngn: number;
  colour: string | null;
  size: string | null;
  measurements: Record<string, number> | null;
  shoppers: { name: string | null; phone: string | null; email: string | null } | null;
};

/** Printable production sheet: per design to make, the cash gap and every paid order. */
async function Sheet({ params }: { params: PageProps<"/dashboard/[id]/production">["params"] }) {
  const { id } = await params;
  const { supabase } = await requireDesigner();
  const { data: campaign } = await supabase.from("campaigns").select("id, title, brand_name").eq("id", id).maybeSingle();
  if (!campaign) notFound(); // RLS: only the owner's campaign

  const report = await buildReport(id);
  const making = report.designs.filter((d) => d.status === "producing" || (d.status === "active" && d.verdict.kind === "make"));
  const { data } = await supabase
    .from("preorders")
    .select("id, design_id, quantity, amount_ngn, colour, size, measurements, shoppers(name, phone, email)")
    .in("design_id", making.map((d) => d.id))
    .eq("status", "paid")
    .order("paid_at");
  const orders = (data ?? []) as unknown as Order[];

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="overline text-muted">{campaign.brand_name}</span>
          <h1 className="h1">Production sheet</h1>
          <p className="body text-muted">{campaign.title}</p>
        </div>
        <PrintButton />
      </header>
      {report.sample && (
        <p className="pw-badge pw-badge--warning self-start">Sample data: seeded shoppers, not real orders</p>
      )}
      {making.length === 0 && <p className="body text-muted">No design is in production or marked Make yet.</p>}
      {making.map((d) => {
        const rows = orders.filter((o) => o.design_id === d.id);
        return (
          <section key={d.id} className="pw-card break-inside-avoid">
            <div className="pw-card__body gap-3! p-5!">
              <h2 className="h3">{d.title}</h2>
              <p className="body">{cashGap(d)}</p>
              <p className="body-sm text-muted">{PRICE_RECHECK}</p>
              <PieceTable matrix={d.pieceMatrix} />
              {d.sizeNote && <p className="body-sm font-semibold">{d.sizeNote}</p>}
              <table className="body-sm w-full text-left">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Customer</th>
                    <th className="py-1 pr-2 font-medium">Phone</th>
                    <th className="py-1 pr-2 font-medium">Pieces</th>
                    <th className="py-1 pr-2 font-medium">Size</th>
                    <th className="py-1 pr-2 font-medium">Colour</th>
                    <th className="py-1 font-medium">Deposit</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => (
                    <tr key={o.id} className="border-t border-line">
                      <td className="py-1.5 pr-2">{o.shoppers?.name ?? "Customer"}</td>
                      <td className="py-1.5 pr-2">{o.shoppers?.phone ?? o.shoppers?.email ?? "–"}</td>
                      <td className="py-1.5 pr-2 tabular-nums">{o.quantity}</td>
                      <td className="py-1.5 pr-2">
                        {o.measurements
                          ? `Custom: ${Object.entries(o.measurements).map(([k, v]) => `${k} ${v}in`).join(", ")}`
                          : (o.size ?? "–")}
                      </td>
                      <td className="py-1.5 pr-2">{o.colour ?? "–"}</td>
                      <td className="py-1.5 tabular-nums">{formatNaira(o.amount_ngn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

export default function ProductionPage({ params }: PageProps<"/dashboard/[id]/production">) {
  return (
    <Suspense
      fallback={
        <p role="status" className="body flex items-center gap-2 text-muted">
          <span className="pw-loader" aria-hidden="true" /> Loading production sheet…
        </p>
      }
    >
      <Sheet params={params} />
    </Suspense>
  );
}
