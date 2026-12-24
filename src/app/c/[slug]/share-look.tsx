"use client";

import { useEffect, useState } from "react";
import { shortLink } from "@/lib/share-card";
import { buildShareImage, loadImage, saveCard, shareCard, type ShareOutcome } from "@/lib/client/share-image";
import { DownloadIcon, SendIcon } from "@/components/pw/icons";

/**
 * "Save" and "Share" under the shopper's own try-on. Nothing happens until they tap: the card is
 * built on the phone, and only the fact that they saved or shared is sent to us (no image).
 */
export function ShareLook({
  slug,
  designId,
  designTitle,
  brand,
  imageUrl,
  recolouredTo,
}: {
  slug: string;
  designId: string;
  designTitle: string;
  brand: string;
  /** The image on screen: the try-on result, or its colour preview. */
  imageUrl: string;
  /** Set when imageUrl is a colour preview: the card then carries both labels. */
  recolouredTo: string | null;
}) {
  const [card, setCard] = useState<{ key: string; blob: Blob | null }>({ key: "", blob: null });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const key = `${imageUrl}|${recolouredTo ?? ""}`;
  const link = typeof window === "undefined" ? "" : shortLink(window.location.origin, slug);

  // Build the card as soon as the image is on screen, so a tap opens the share sheet at once
  // (browsers only allow it straight after the tap).
  useEffect(() => {
    let live = true;
    loadImage(imageUrl)
      .then((img) => buildShareImage(img, { designTitle, brand, link: shortLink(window.location.origin, slug), recolouredTo }))
      .then(
        (blob) => live && setCard({ key, blob }),
        () => live && setCard({ key, blob: null }),
      );
    return () => {
      live = false;
    };
  }, [key, imageUrl, designTitle, brand, slug, recolouredTo]);

  async function run(kind: "share" | "save") {
    setMessage("");
    setBusy(true);
    try {
      const blob =
        card.key === key && card.blob
          ? card.blob
          : await buildShareImage(await loadImage(imageUrl), { designTitle, brand, link, recolouredTo });
      const result: ShareOutcome = kind === "save" ? saveCard(blob, designTitle) : await shareCard(blob, designTitle, link);
      if (result.outcome === "shared" || result.outcome === "saved") {
        fetch(`/api/c/${slug}/shares`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ designId, kind: result.outcome }),
        }).catch(() => null);
      }
      if ("message" in result) setMessage(result.message);
    } catch {
      setMessage("We couldn’t make the picture on this phone. Try again, or take a screenshot instead.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="pw-btn pw-btn--secondary" disabled={busy} onClick={() => run("save")}>
          <DownloadIcon /> Save
        </button>
        <button type="button" className="pw-btn pw-btn--secondary" disabled={busy} onClick={() => run("share")}>
          <SendIcon /> Share
        </button>
      </div>
      <p className="caption text-muted">
        Only you can save or share this, and only when you tap. The picture always says “AI-generated preview”.
      </p>
      {message && (
        <p role="status" className="body-sm">
          {message}
        </p>
      )}
    </div>
  );
}
