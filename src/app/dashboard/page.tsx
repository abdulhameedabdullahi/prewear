import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireDesigner } from "@/lib/auth";
import { formatDate, formatNaira } from "@/lib/format";

export const metadata: Metadata = { title: "Campaigns" };

type Row = {
  id: string;
  title: string;
  status: string;
  closes_at: string;
  designs: { id: string; preorders: { amount_ngn: number; status: string }[] }[];
};

async function CampaignList() {
  const { supabase } = await requireDesigner();
  const { data } = await supabase
    .from("campaigns")
    .select("id, title, status, closes_at, designs(id, preorders(amount_ngn, status))")
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as Row[];

  if (!rows.length) {
    return (
      <div className="card flex flex-col items-start gap-3">
        <p>No campaigns yet. Create one with 2–5 unreleased designs and share it on WhatsApp.</p>
        <Link href="/dashboard/new" className="btn-primary">
          Create your first campaign
        </Link>
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((c) => {
        const paid = c.designs.flatMap((d) => d.preorders).filter((p) => p.status === "paid");
        const committed = paid.reduce((s, p) => s + p.amount_ngn, 0);
        return (
          <li key={c.id}>
            <Link href={`/dashboard/${c.id}`} className="card flex flex-col gap-2 hover:border-accent">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{c.title}</h2>
                <span className="rounded-full bg-background px-2 py-0.5 text-xs uppercase">{c.status}</span>
              </div>
              <p className="text-sm text-muted">
                {paid.length} deposits · {formatNaira(committed)} committed · closes {formatDate(c.closes_at)}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Your campaigns</h1>
      <Suspense fallback={<p className="text-muted">Loading campaigns…</p>}>
        <CampaignList />
      </Suspense>
    </div>
  );
}
