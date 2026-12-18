import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireDesigner } from "@/lib/auth";
import { formatDate, formatNaira } from "@/lib/format";
import { env } from "@/lib/env";
import type { Campaign, Design } from "@/lib/campaigns";
import { AddDesignForm } from "./add-design-form";
import { PublishButton } from "./publish-button";
import { ShareSheet } from "./share-sheet";

async function Editor({ params }: { params: PageProps<"/dashboard/[id]">["params"] }) {
  const { id } = await params;
  const { supabase } = await requireDesigner();
  const { data: campaign } = await supabase.from("campaigns").select("*").eq("id", id).maybeSingle<Campaign>();
  if (!campaign) notFound();
  const { data } = await supabase.from("designs").select("*").eq("campaign_id", id).order("position");
  const designs = (data ?? []) as Design[];
  const link = `${env().NEXT_PUBLIC_APP_URL}/c/${campaign.slug}`;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{campaign.brand_name}</p>
          <h1 className="text-2xl font-semibold">{campaign.title}</h1>
          <p className="text-sm text-muted">
            {campaign.status} · {campaign.deposit_pct}% deposit · closes {formatDate(campaign.closes_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {campaign.status === "draft" && <PublishButton campaignId={campaign.id} disabled={!designs.length} />}
          {campaign.status !== "draft" && (
            <Link href={`/dashboard/${campaign.id}/report`} className="btn-primary">
              Open dashboard
            </Link>
          )}
        </div>
      </header>

      {campaign.status === "live" && <ShareSheet link={link} brand={campaign.brand_name} title={campaign.title} />}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Designs ({designs.length}/5)</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {designs.map((d, i) => (
            <li key={d.id} className="card flex flex-col gap-1">
              <span className="text-xs font-semibold text-gold">Design {String.fromCharCode(65 + i)}</span>
              <h3 className="font-semibold">{d.title}</h3>
              <p className="text-sm text-muted">
                {formatNaira(d.price_ngn)} · produce at {d.threshold} deposits
              </p>
              <p className="text-sm text-muted">
                {[...d.colourways, ...d.sizes].join(" · ")}
                {d.allows_custom ? " · custom measurements" : ""}
              </p>
            </li>
          ))}
        </ul>
        {designs.length < 5 && campaign.status !== "closed" && <AddDesignForm campaignId={campaign.id} />}
      </section>
    </div>
  );
}

export default function CampaignEditorPage({ params }: PageProps<"/dashboard/[id]">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading campaign…</p>}>
      <Editor params={params} />
    </Suspense>
  );
}
