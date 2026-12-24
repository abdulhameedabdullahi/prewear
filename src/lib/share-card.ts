// The "Save" / "Share" image: the shopper's try-on result with a footer strip. Pure layout, so it
// is unit-tested; src/lib/client/share-image.ts draws it on a canvas. The labels are not options:
// every card says "AI-generated preview", and a recoloured one also says it is an approximate
// colour preview. Nothing here can turn either off.

export const AI_LABEL = "AI-generated preview";
export const COLOUR_LABEL = "Colour preview (approximate)";

/** Widest card we make: enough for any phone screen, small enough to send on mobile data. */
export const SHARE_MAX_WIDTH = 1080;
/** Footer height as a share of the card width. */
export const SHARE_FOOTER_RATIO = 0.3;

export type ShareCardInput = {
  /** Size of the try-on image. */
  imageWidth: number;
  imageHeight: number;
  designTitle: string;
  brand: string;
  /** Short campaign link, e.g. "prewear.app/c/demo" (see shortLink). */
  link: string;
  /** The colourway name when the image is a colour preview (recoloured on the phone), else null. */
  recolouredTo: string | null;
};

export type ShareText = { role: "title" | "brand" | "link"; text: string };

export type ShareCardLayout = {
  width: number;
  height: number;
  /** The try-on image is drawn at (0, 0) with this size; the footer sits below it. */
  image: { width: number; height: number };
  footer: { y: number; height: number; padding: number };
  texts: ShareText[];
  /** Badges, drawn in the footer, in order. Always starts with AI_LABEL. */
  labels: string[];
};

/** "https://www.prewear.app" + "demo" → "prewear.app/c/demo" */
export function shortLink(origin: string, slug: string) {
  const host = origin.replace(/^[a-z]+:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
  return `${host}/c/${slug}`;
}

/** Every label a card must carry. A colour preview carries both. */
export function shareLabels(recolouredTo: string | null) {
  return recolouredTo ? [AI_LABEL, `${COLOUR_LABEL} · ${recolouredTo}`] : [AI_LABEL];
}

export function shareCardLayout(input: ShareCardInput): ShareCardLayout {
  const width = Math.min(SHARE_MAX_WIDTH, Math.max(1, Math.round(input.imageWidth)));
  const imageHeight = Math.round((input.imageHeight / Math.max(1, input.imageWidth)) * width);
  const footerHeight = Math.round(width * SHARE_FOOTER_RATIO);
  return {
    width,
    height: imageHeight + footerHeight,
    image: { width, height: imageHeight },
    footer: { y: imageHeight, height: footerHeight, padding: Math.round(width * 0.045) },
    texts: [
      { role: "title", text: input.designTitle },
      { role: "brand", text: `by ${input.brand}` },
      { role: "link", text: input.link },
    ],
    labels: shareLabels(input.recolouredTo),
  };
}

/** "Ankara wrap dress, puff sleeves" → "prewear-ankara-wrap-dress-puff-sleeves.jpg" */
export function shareFileName(designTitle: string) {
  const slug = designTitle
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `prewear-${slug || "look"}.jpg`;
}
