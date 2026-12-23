import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { campaignBySlug, designsFor } from "@/lib/campaigns";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";

/**
 * Link-preview cards (PRD F5) for WhatsApp, X and other apps: 1200×630 PNGs drawn with next/og.
 * Used by the opengraph-image and twitter-image files of the landing page and of /c/[slug].
 */
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

const PAPER = "#F5F0E8";
const INK = "#25211F";
const MUTED = "#6B625A";
const OXBLOOD = "#803B43";

/**
 * A file from the repo, or null if it can't be read (the card then degrades instead of failing).
 * Callers pass literal paths so the deployment bundles only these files.
 */
async function repoFile(path: string) {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

/**
 * Playfair Display and DM Sans from assets/fonts (static TTFs: next/og can't read WOFF2).
 * A missing file is skipped and next/og falls back to its built-in sans-serif.
 */
async function fonts() {
  const files = [
    { name: "Playfair Display", path: join(process.cwd(), "assets/fonts/PlayfairDisplay-Medium.ttf"), weight: 500 },
    { name: "DM Sans", path: join(process.cwd(), "assets/fonts/DMSans-Regular.ttf"), weight: 400 },
    { name: "DM Sans", path: join(process.cwd(), "assets/fonts/DMSans-Medium.ttf"), weight: 500 },
  ] as const;
  const loaded = await Promise.all(
    files.map(async (f) => {
      const data = await repoFile(f.path);
      return data && { name: f.name, data, weight: f.weight, style: "normal" as const };
    }),
  );
  return loaded.filter((f) => f !== null);
}

/** An SVG from public/brand as a data URL, so next/og needs no network. */
async function svgDataUrl(path: string) {
  const data = await repoFile(path);
  return data ? `data:image/svg+xml;base64,${data.toString("base64")}` : null;
}
const wordmarkSvg = () => svgDataUrl(join(process.cwd(), "public/brand/prewear-wordmark.svg"));
const monogramSvg = () => svgDataUrl(join(process.cwd(), "public/brand/prewear-icon.svg"));

/** Landing card: Warm Paper, the wordmark centred, the tagline below. */
export async function landingCard() {
  const wordmark = await wordmarkSvg();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 24,
          background: PAPER,
          color: INK,
        }}
      >
        {wordmark ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={wordmark} alt="PreWear" width={640} height={195} />
        ) : (
          <div style={{ fontFamily: "Playfair Display", fontSize: 120 }}>PreWear</div>
        )}
        <div style={{ fontFamily: "DM Sans", fontSize: 40, color: MUTED }}>
          Your customers PreWear it. You only make what sells.
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: await fonts() },
  );
}

/** The campaign's first garment as a data URL (it lives in private storage), or null. */
async function firstGarment(campaignId: string) {
  try {
    const design = (await designsFor(campaignId)).find((d) => d.garment_image_path);
    if (!design?.garment_image_path) return null;
    const { data } = await adminClient().storage.from(BUCKETS.garments).download(design.garment_image_path);
    if (!data) return null;
    return `data:${data.type || "image/jpeg"};base64,${Buffer.from(await data.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Campaign card: the designer's brand and campaign title on the left, the first garment on the
 * right (4:5, rounded), "Try it on before it's made", and a small PreWear mark bottom left.
 * An unknown or draft campaign gets the landing card.
 */
export async function campaignCard(slug: string) {
  let campaign;
  try {
    campaign = await campaignBySlug(slug);
  } catch {
    return landingCard();
  }
  const [garment, monogram, loadedFonts] = await Promise.all([firstGarment(campaign.id), monogramSvg(), fonts()]);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: PAPER, color: INK, padding: 60, gap: 56 }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 20, paddingTop: 24 }}>
            <div style={{ fontFamily: "Playfair Display", fontSize: 36, color: OXBLOOD }}>{campaign.brand_name}</div>
            <div style={{ fontFamily: "Playfair Display", fontSize: 68, lineHeight: 1.08, letterSpacing: "-0.01em" }}>
              {campaign.title}
            </div>
            <div style={{ fontFamily: "DM Sans", fontSize: 32, color: MUTED, marginTop: 8 }}>Try it on before it’s made</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {monogram && <img src={monogram} alt="" width={44} height={44} />}
            <div style={{ fontFamily: "DM Sans", fontWeight: 500, fontSize: 26 }}>PreWear</div>
          </div>
        </div>
        {garment && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={garment} alt="" width={408} height={510} style={{ borderRadius: 12, objectFit: "cover" }} />
        )}
      </div>
    ),
    { ...OG_SIZE, fonts: loadedFonts },
  );
}
