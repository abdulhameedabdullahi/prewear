"use client";

import { useState, useSyncExternalStore } from "react";
import { clothingMask, colourModel, colourPreviewUrl } from "@/lib/client/segment";
import { Loader } from "@/components/pw/brand";

export type Swatch = { name: string; hex: string | null; photoUrl: string | null };
export type ColourView = { colour: string; url: string };

/** Shown with the colour buttons of a design made in a multi-colour print. */
export const PATTERNED_NOTE = "This fabric has a print, so the colour preview is only a rough guide. Check the real fabric photo.";
export const PREVIEW_UNAVAILABLE = "Colour preview isn’t available for this photo.";
/** The model or its files couldn't be loaded (offline, blocked, out of memory). */
export const MODEL_UNAVAILABLE = "Colour preview isn’t available right now.";

/**
 * The designer's colourways as buttons under a finished try-on. Tapping one recolours the
 * clothing in the shopper's own result, on the phone, with no credits. The first colourway is
 * the one in the designer's photo, so it shows the try-on as made.
 */
export function ColourPreview({
  slug,
  designId,
  resultUrl,
  swatches,
  patterned,
  value,
  onChange,
}: {
  slug: string;
  designId: string;
  resultUrl: string;
  swatches: Swatch[];
  patterned: boolean;
  value: ColourView | null;
  onChange: (v: ColourView | null, colour: string) => void;
}) {
  const [status, setStatus] = useState<"idle" | "loading" | "unavailable">("idle");
  // Preloaded while the try-ons were made (segment.ts preloadColourModel), or loaded on a tap.
  const model = useSyncExternalStore(colourModel.subscribe, colourModel.get, colourModel.getServer);
  const usable = swatches.filter((s) => s.hex);
  if (usable.length < 2 || usable[0].name !== swatches[0]?.name) return null;
  if (model === "failed") return <p className="body-sm text-muted">{MODEL_UNAVAILABLE}</p>;
  if (status === "unavailable") return <p className="body-sm text-muted">{PREVIEW_UNAVAILABLE}</p>;
  // Still downloading: the buttons wait instead of a tap hanging.
  const preparing = model === "loading";

  const selected = value?.colour ?? usable[0].name;
  const photo = swatches.find((s) => s.name === selected)?.photoUrl;

  async function pick(s: Swatch) {
    // Which colourways shoppers look at (best-effort, never blocks).
    fetch(`/api/c/${slug}/colours`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ designId, colour: s.name }),
    }).catch(() => null);
    if (s.name === usable[0].name) return onChange(null, s.name);
    setStatus("loading");
    const mask = await clothingMask(resultUrl);
    if (colourModel.get() === "failed") return onChange(null, usable[0].name); // shows MODEL_UNAVAILABLE
    if (!mask || !mask.mask.length) {
      setStatus("unavailable");
      return onChange(null, usable[0].name);
    }
    try {
      onChange({ colour: s.name, url: await colourPreviewUrl(resultUrl, mask, s.hex!) }, s.name);
      setStatus("idle");
    } catch {
      setStatus("unavailable");
      onChange(null, usable[0].name);
    }
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1">
        <span className="h4" id={`colours-${designId}`}>
          See it in another colour
        </span>
        <p className="body-sm text-muted">On your own try-on, straight away. An approximate preview, made on your phone.</p>
      </div>
      <div className="pw-chips" role="group" aria-labelledby={`colours-${designId}`}>
        {usable.map((s, i) => (
          <button
            key={s.name}
            type="button"
            className="pw-chip min-h-11! gap-2!"
            aria-pressed={selected === s.name}
            disabled={preparing || status === "loading"}
            onClick={() => pick(s)}
          >
            <span aria-hidden="true" className="size-4 rounded-full border border-line-strong" style={{ background: s.hex! }} />
            {s.name}
            {i === 0 && <span className="text-muted"> (as tried on)</span>}
          </button>
        ))}
      </div>
      {(preparing || status === "loading") && (
        <p role="status" className="body-sm flex items-center gap-2 text-muted">
          <Loader /> {preparing ? "Preparing colour preview…" : "Finding the clothes in your preview…"}
        </p>
      )}
      {patterned && <p className="body-sm">{PATTERNED_NOTE}</p>}
      {photo && (
        <figure className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo}
            alt={`Real ${selected} fabric, photographed by the designer`}
            className="aspect-square w-20 rounded-md border border-line object-cover"
          />
          <figcaption className="caption">
            <strong>Real {selected} fabric</strong>, photographed by the designer.
          </figcaption>
        </figure>
      )}
    </div>
  );
}
