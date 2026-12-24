"use client";

import { shareCardLayout, shareFileName, type ShareCardInput } from "@/lib/share-card";

/**
 * Draws the share card (lib/share-card.ts) on a canvas, on the shopper's phone. The image never
 * goes to our server. Always the light brand palette, so a saved card looks the same whatever
 * theme the phone is in.
 */
const PALETTE = { paper: "#f5f0e8", ink: "#25211f", muted: "#6b625a", oxblood: "#803b43", stone: "#d8cfc2" };

function fonts() {
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue("--font-playfair").trim();
  const sans = css.getPropertyValue("--font-dm-sans").trim();
  return {
    display: `${display ? `${display}, ` : ""}Georgia, "Times New Roman", serif`,
    sans: `${sans ? `${sans}, ` : ""}system-ui, -apple-system, "Segoe UI", sans-serif`,
  };
}

/** Shortens text with "…" until it fits. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Loads an image so its pixels can be read (the result URL is on another origin). */
export function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  return img.decode().then(() => img);
}

type Source = HTMLImageElement | HTMLCanvasElement;
const sizeOf = (s: Source) =>
  "naturalWidth" in s ? { w: s.naturalWidth, h: s.naturalHeight } : { w: s.width, h: s.height };

/** The finished card as a JPEG. */
export async function buildShareImage(source: Source, input: Omit<ShareCardInput, "imageWidth" | "imageHeight">): Promise<Blob> {
  const { w, h } = sizeOf(source);
  const layout = shareCardLayout({ ...input, imageWidth: w, imageHeight: h });
  const f = fonts();
  const W = layout.width;
  const titlePx = Math.round(W * 0.052);
  const bodyPx = Math.round(W * 0.03);
  const labelPx = Math.round(W * 0.026);
  // Canvas text only uses a web font once it has loaded.
  await Promise.all([
    document.fonts?.load(`400 ${titlePx}px ${f.display}`),
    document.fonts?.load(`500 ${labelPx}px ${f.sans}`),
  ]).catch(() => null);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0, layout.image.width, layout.image.height);

  const { y, height, padding: p } = layout.footer;
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, y, W, height);
  ctx.fillStyle = PALETTE.stone;
  ctx.fillRect(0, y, W, Math.max(1, Math.round(W / 540)));

  const text = (role: string) => layout.texts.find((t) => t.role === role)!.text;
  ctx.textBaseline = "alphabetic";
  // Design name, in the display face.
  ctx.font = `400 ${titlePx}px ${f.display}`;
  ctx.fillStyle = PALETTE.ink;
  const titleY = y + p + titlePx;
  ctx.fillText(fit(ctx, text("title"), W - 2 * p), p, titleY);
  // "by Brand" on the left, the campaign link on the right.
  const lineY = titleY + bodyPx * 1.7;
  ctx.font = `600 ${bodyPx}px ${f.sans}`;
  ctx.fillStyle = PALETTE.oxblood;
  const link = fit(ctx, text("link"), (W - 2 * p) * 0.55);
  const linkW = ctx.measureText(link).width;
  ctx.fillText(link, W - p - linkW, lineY);
  ctx.font = `400 ${bodyPx}px ${f.sans}`;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(fit(ctx, text("brand"), W - 3 * p - linkW), p, lineY);

  // The labels: ink pills with a gold stitch mark, like the pw-ai badge. Always drawn.
  ctx.font = `500 ${labelPx}px ${f.sans}`;
  const padX = Math.round(labelPx * 0.8);
  const pillH = Math.round(labelPx * 2);
  let x = p;
  const pillY = y + height - p - pillH;
  for (const label of layout.labels) {
    const t = fit(ctx, label, W - 2 * p - 2 * padX - labelPx);
    const pillW = ctx.measureText(t).width + 2 * padX + labelPx;
    if (x + pillW > W - p && x > p) break; // never happens with two labels at these sizes
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.roundRect(x, pillY, pillW, pillH, Math.round(labelPx * 0.4));
    ctx.fill();
    ctx.fillStyle = "#b99a70";
    ctx.fillRect(x + padX, pillY + pillH / 2 - 1, Math.round(labelPx * 0.55), 2);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillText(t, x + padX + labelPx, pillY + pillH / 2 + labelPx * 0.36);
    x += pillW + Math.round(labelPx * 0.5);
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/jpeg", 0.9),
  );
}

export type ShareOutcome =
  | { outcome: "shared" }
  | { outcome: "saved"; message: string }
  | { outcome: "cancelled" }
  | { outcome: "failed"; message: string };

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** "Save": download the card to the phone. */
export function saveCard(blob: Blob, designTitle: string): ShareOutcome {
  download(blob, shareFileName(designTitle));
  return { outcome: "saved", message: "Saved to your phone." };
}

/**
 * "Share": the phone's share sheet with the image (WhatsApp, Instagram…). Where a browser can't
 * share files, the card is downloaded and the campaign link copied instead, and we say so.
 */
export async function shareCard(blob: Blob, designTitle: string, link: string): Promise<ShareOutcome> {
  const file = new File([blob], shareFileName(designTitle), { type: "image/jpeg" });
  const data = { files: [file], title: designTitle, text: `https://${link}` };
  if (navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
      return { outcome: "shared" };
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return { outcome: "cancelled" };
      // Anything else (e.g. NotAllowedError): fall through to save + copy.
    }
  }
  download(blob, file.name);
  const copied = await navigator.clipboard?.writeText(`https://${link}`).then(
    () => true,
    () => false,
  );
  return {
    outcome: "saved",
    message: copied
      ? "This browser can’t share images, so we saved the picture and copied the link. Paste it with the picture in WhatsApp or Instagram."
      : `This browser can’t share images, so we saved the picture. The link is ${link}.`,
  };
}
