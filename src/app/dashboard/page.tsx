import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireDesigner } from "@/lib/auth";
import { formatDate, formatNairaShort } from "@/lib/format";
import { EmptyState } from "@/components/pw/brand";
import { CampaignBadge } from "@/components/pw/status";
import { SIMULATED_DEPOSIT } from "@/lib/honesty";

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
      <EmptyState
        title="Your first collection starts here."
        body="Add two to five unreleased designs, share one link, and let your customers show you what to make."
        action={
          <Link href="/dashboard/new" className="pw-btn pw-btn--primary">
            Start a campaign
          </Link>
        }
      />
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((c) => {
        const paid = c.designs.flatMap((d) => d.preorders).filter((p) => p.status === "paid");
        const committed = paid.reduce((s, p) => s + p.amount_ngn, 0);
        return (
          <li key={c.id}>
            <Link
              href={`/dashboard/${c.id}`}
              className="pw-card flex h-full flex-col transition-shadow hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus lg:hover:shadow-[var(--shadow-lift)]"
            >
              <div className="pw-card__body gap-3! p-5!">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="title">{c.title}</h2>
                  <CampaignBadge status={c.status} />
                </div>
                <div className="flex gap-6">
                  <div>
                    <p className="h4">{paid.length}</p>
                    <p className="body-sm text-muted">deposits</p>
                  </div>
                  <div>
                    <p className="h4">{formatNairaShort(committed)}</p>
                    <p className="body-sm text-muted" title={SIMULATED_DEPOSIT}>
                      committed (simulated)
                    </p>
                  </div>
                </div>
                <p className="body-sm text-muted">Closes {formatDate(c.closes_at)}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="h1">Your campaigns</h1>
      <Suspense
        fallback={
          <p role="status" className="body flex items-center gap-2 text-muted">
            <span className="pw-loader" aria-hidden="true" /> Loading campaigns…
          </p>
        }
      >
        <CampaignList />
      </Suspense>
    </div>
  );
}
