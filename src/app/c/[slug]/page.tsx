import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { adminClient, BUCKETS, signedUrl } from "@/lib/supabase/admin";
import { campaignBySlug, designsFor } from "@/lib/campaigns";
import { HttpError } from "@/lib/http";
import { CONSENT_TEXT_VERSION, consentPoints, deletionDate } from "@/lib/consent";
import { depositFor, formatDate } from "@/lib/format";
import { detailsFor } from "@/lib/colourways";
import { CustomerFlow, type PublicDesign, type SampleModel } from "./customer-flow";

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  try {
    const c = await campaignBySlug(slug);
    return {
      title: `${c.title} by ${c.brand_name}`,
      description: `See ${c.brand_name}'s new designs on you before they're made. Reserve yours with a refundable deposit.`,
    };
  } catch {
    return { title: "Campaign" };
  }
}

async function Campaign({ params }: { params: PageProps<"/c/[slug]">["params"] }) {
  const { slug } = await params;
  let campaign;
  try {
    campaign = await campaignBySlug(slug);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
  const db = adminClient();
  await db.from("link_opens").insert({ campaign_id: campaign.id } as never);

  const designs = await designsFor(campaign.id);
  const publicDesigns: PublicDesign[] = await Promise.all(
    designs.map(async (d, i) => ({
      id: d.id,
      label: `Design ${String.fromCharCode(65 + i)}`,
      title: d.title,
      description: d.description,
      audience: d.audience,
      priceNgn: d.price_ngn,
      depositNgn: depositFor(d.price_ngn, campaign.deposit_pct),
      colourways: d.colourways,
      swatches: await Promise.all(
        detailsFor(d.colourways, d.colour_details).map(async (c) => ({
          name: c.name,
          hex: c.hex,
          photoUrl: c.photo_path ? await signedUrl(BUCKETS.garments, c.photo_path) : null,
        })),
      ),
      patterned: d.patterned,
      allowSuggestions: d.allow_suggestions,
      sizes: d.sizes,
      allowsCustom: d.allows_custom,
      garmentUrl: d.garment_image_path ? await signedUrl(BUCKETS.garments, d.garment_image_path) : null,
      fabricUrl: d.fabric_image_path ? await signedUrl(BUCKETS.garments, d.fabric_image_path) : null,
      backGarmentUrl: d.back_image_path ? await signedUrl(BUCKETS.garments, d.back_image_path) : null,
    })),
  );

  // F20: the demo campaign offers seeded, consenting sample models so judges spend no credits.
  let samples: SampleModel[] = [];
  if (campaign.is_demo) {
    const { data } = await db
      .from("photos")
      .select("id, storage_path, shoppers!inner(campaign_id, name)")
      .eq("shoppers.campaign_id", campaign.id)
      .like("storage_path", "demo/%")
      .is("deleted_at", null);
    samples = await Promise.all(
      ((data ?? []) as unknown as { id: string; storage_path: string; shoppers: { name: string | null } }[]).map(
        async (p) => ({ id: p.id, name: p.shoppers.name ?? "Sample model", url: await signedUrl(BUCKETS.photos, p.storage_path) }),
      ),
    );
  }

  const { data: designer } = await db
    .from("designers")
    .select("whatsapp_number")
    .eq("id", campaign.designer_id)
    .maybeSingle<{ whatsapp_number: string | null }>();
  const deleteOn = formatDate(
    deletionDate(campaign.closes_at, campaign.photo_retention_days),
  );

  return (
    <CustomerFlow
      slug={slug}
      brand={campaign.brand_name}
      title={campaign.title}
      status={campaign.status}
      depositPct={campaign.deposit_pct}
      designs={publicDesigns}
      samples={samples}
      consent={{ version: CONSENT_TEXT_VERSION, points: consentPoints(campaign.brand_name, deleteOn), deleteOn }}
      designerWhatsapp={designer?.whatsapp_number ?? null}
    />
  );
}

export default function CampaignPage({ params }: PageProps<"/c/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-4 py-6 pb-10">
      <Suspense
        fallback={
          <p role="status" className="body flex items-center gap-2 text-muted">
            <span className="pw-loader" aria-hidden="true" /> Loading the designs…
          </p>
        }
      >
        <Campaign params={params} />
      </Suspense>
    </main>
  );
}
