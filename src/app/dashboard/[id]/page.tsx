import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireDesigner } from "@/lib/auth";
import { formatDate, formatNaira } from "@/lib/format";
import { env } from "@/lib/env";
import { BUCKETS, signedUrl } from "@/lib/supabase/admin";
import type { Campaign, Design } from "@/lib/campaigns";
import { CampaignBadge } from "@/components/pw/status";
import { Alert } from "@/components/pw/brand";
import { AddDesignForm } from "./add-design-form";
import { ReplaceGarment } from "./replace-garment";
import { PublishButton } from "./publish-button";
import { ShareSheet } from "./share-sheet";

async function Editor({ params }: { params: PageProps<"/dashboard/[id]">["params"] }) {
  const { id } = await params;
  const { supabase } = await requireDesigner();
  const { data: campaign } = await supabase.from("campaigns").select("*").eq("id", id).maybeSingle<Campaign>();
  if (!campaign) notFound();
  const { data } = await supabase.from("designs").select("*").eq("campaign_id", id).order("position");
  const designs = (data ?? []) as Design[];
  const images = await Promise.all(
    designs.map((d) => (d.garment_image_path ? signedUrl(BUCKETS.garments, d.garment_image_path).catch(() => null) : null)),
  );
  const link = `${env().NEXT_PUBLIC_APP_URL}/c/${campaign.slug}`;
  // CHANGE: the verdict that sent each copied design here, pinned at the top.
  const pinned = designs.filter((d) => d.revision_note);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <span className="overline text-muted">{campaign.brand_name}</span>
          <h1 className="h1">{campaign.title}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <CampaignBadge status={campaign.status} />
            <span className="body-sm text-muted">
              {campaign.deposit_pct}% deposit · closes {formatDate(campaign.closes_at)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {campaign.status === "draft" && <PublishButton campaignId={campaign.id} disabled={!designs.length} />}
          {campaign.status !== "draft" && (
            <Link
              href={`/dashboard/${campaign.id}/report`}
              className={`pw-btn ${campaign.status === "live" ? "pw-btn--secondary" : "pw-btn--primary"}`}
            >
              Open demand report
            </Link>
          )}
        </div>
      </header>

      {pinned.length > 0 && (
        <Alert tone="info" title={pinned.length === 1 ? `Why you’re changing ${pinned[0].title}` : "Why you’re changing these designs"}>
          {pinned.map((d) => (
            <p key={d.id}>
              {pinned.length > 1 && <strong>{d.title}: </strong>}
              {d.revision_note}
            </p>
          ))}
          {campaign.status === "draft" && <p>Edit the design below to change its colour, price or length, then publish.</p>}
        </Alert>
      )}

      {designs
        .filter((d) => d.tryon_blocked_reason)
        .map((d) => (
          <Alert key={d.id} tone="error" title={`Shoppers can’t try on ${d.title}`}>
            <p>
              The try-on service couldn’t use its photo. Shoppers still see the design and can reserve it, but they can’t try
              it on. Upload a clearer photo: the garment alone, filling the frame, on a plain background.
            </p>
            <ReplaceGarment designId={d.id} />
          </Alert>
        ))}

      {campaign.status === "live" && <ShareSheet link={link} brand={campaign.brand_name} title={campaign.title} />}

      <section className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <h2 className="h3">Designs</h2>
          <span className="pw-badge pw-badge--neutral">{designs.length} of 5</span>
        </div>
        {designs.length > 0 && (
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {designs.map((d, i) => (
              <li key={d.id} className="pw-card flex flex-col">
                <div className="pw-figure pw-weave">
                  {images[i] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={images[i]} alt={d.title} className="absolute inset-0 size-full object-cover" />
                  )}
                </div>
                <div className="pw-card__body flex-1">
                  <span className="collection-no text-gold-text">Design {String.fromCharCode(65 + i)}</span>
                  <h3 className="title">{d.title}</h3>
                  <p className="body-sm text-muted">
                    {[...d.colourways, ...d.sizes].join(" · ")}
                    {d.allows_custom ? " · Made to measure" : ""}
                  </p>
                  <div className="mt-auto flex items-baseline justify-between gap-2">
                    <span className="pw-price">{formatNaira(d.price_ngn)}</span>
                    <span className="body-sm text-muted">
                      target {Math.max(d.min_order_pieces, d.break_even_pieces)} pcs
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {campaign.status === "draft" && designs.length > 0 && (
          <div className="flex max-w-2xl flex-col gap-3">
            {designs.map((d, i) => (
              // A copy made by CHANGE opens straight away: changing it is why it's here.
              <details key={d.id} className="pw-card" open={Boolean(d.revision_note)}>
                <summary className="title cursor-pointer p-4">
                  Edit Design {String.fromCharCode(65 + i)}: {d.title}
                </summary>
                <div className="px-4 pb-5">
                  <AddDesignForm campaignId={campaign.id} design={d} />
                </div>
              </details>
            ))}
          </div>
        )}
        {designs.length < 5 && campaign.status !== "closed" && (
          <AddDesignForm campaignId={campaign.id} primary={designs.length === 0} />
        )}
      </section>
    </div>
  );
}

export default function CampaignEditorPage({ params }: PageProps<"/dashboard/[id]">) {
  return (
    <Suspense
      fallback={
        <p role="status" className="body flex items-center gap-2 text-muted">
          <span className="pw-loader" aria-hidden="true" /> Loading campaign…
        </p>
      }
    >
      <Editor params={params} />
    </Suspense>
  );
}
