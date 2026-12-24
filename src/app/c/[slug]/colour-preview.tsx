"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clothingMask, colourModel, colourPreviewUrl } from "@/lib/client/segment";
import { hslToHex, nearestNamedColour } from "@/lib/palette";
import { Loader } from "@/components/pw/brand";
import { CheckIcon } from "@/components/pw/icons";

export type Swatch = { name: string; hex: string | null; photoUrl: string | null };
/** A colour on screen in the preview: an offered colourway, or one the shopper suggested. */
export type PreviewColour = { name: string; hex: string; suggested: boolean };
/** "This is the colour I'd buy". */
export type ChosenColour = PreviewColour;

/** Shown with the colour buttons of a design made in a multi-colour print. */
export const PATTERNED_NOTE = "This fabric has a print, so the colour preview is only a rough guide. Check the real fabric photo.";
export const PREVIEW_UNAVAILABLE = "Colour preview isn’t available for this photo.";
/** The model or its files couldn't be loaded (offline, blocked, out of memory). */
export const MODEL_UNAVAILABLE = "Colour preview isn’t available right now.";

/** "Close to wine": a suggested colour's printed name (colour is never shown alone). */
export const suggestedName = (hex: string) => `Close to ${nearestNamedColour(hex).name.toLowerCase()}`;

/** How long the picker waits after the last move before recolouring (it's heavy on a phone). */
const PICKER_SETTLE_MS = 250;

export type RecolourState = { url: string | null; status: "idle" | "working" | "done" | "unavailable" };

/**
 * A result recoloured to `hex` on the phone (lib/client/segment.ts): no credits. Used for the
 * front and the back view, with the same colour. Masks and previews are cached per image.
 */
export function useRecolour(resultUrl: string | null, hex: string | null): RecolourState {
  const key = resultUrl && hex ? `${resultUrl}|${hex}` : null;
  const [state, setState] = useState<{ key: string; url: string | null; status: "done" | "unavailable" } | null>(null);
  useEffect(() => {
    if (!resultUrl || !hex) return;
    let live = true;
    const k = `${resultUrl}|${hex}`;
    (async () => {
      const mask = await clothingMask(resultUrl);
      if (!live) return;
      if (!mask || !mask.mask.length) return setState({ key: k, url: null, status: "unavailable" });
      try {
        const url = await colourPreviewUrl(resultUrl, mask, hex);
        if (live) setState({ key: k, url, status: "done" });
      } catch {
        if (live) setState({ key: k, url: null, status: "unavailable" });
      }
    })();
    return () => {
      live = false;
    };
  }, [resultUrl, hex]);
  if (!key) return { url: null, status: "idle" };
  if (state?.key !== key) return { url: null, status: "working" };
  return state;
}

/**
 * Under a finished try-on: every offered colour as a named swatch, plus "Suggest a colour" (a
 * picker) when the designer allows it. Any colour previews on the shopper's own try-on; one can
 * be marked "This is the colour I'd buy". The first swatch is the colour in the designer's photo,
 * so it shows the try-on as made.
 */
export function ColourPreview({
  slug,
  designId,
  swatches,
  allowSuggestions,
  patterned,
  preview,
  onPreview,
  chosen,
  onChoose,
  front,
}: {
  slug: string;
  designId: string;
  swatches: Swatch[];
  allowSuggestions: boolean;
  patterned: boolean;
  preview: PreviewColour | null;
  onPreview: (c: PreviewColour | null) => void;
  chosen: ChosenColour | null;
  onChoose: (c: ChosenColour) => void;
  /** The front result's recolour: drives "Finding the clothes…" and "isn't available". */
  front: RecolourState;
}) {
  const model = useSyncExternalStore(colourModel.subscribe, colourModel.get, colourModel.getServer);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(chosen?.suggested ? chosen.hex : null);
  const usable = swatches.filter((s): s is Swatch & { hex: string } => !!s.hex);
  if (!usable.length || usable[0].name !== swatches[0]?.name || (usable.length < 2 && !allowSuggestions)) return null;
  if (model === "failed") return <p className="body-sm text-muted">{MODEL_UNAVAILABLE}</p>;
  if (front.status === "unavailable") return <p className="body-sm text-muted">{PREVIEW_UNAVAILABLE}</p>;
  // Still downloading: the buttons wait instead of a tap hanging.
  const preparing = model === "loading";
  const busy = preparing || front.status === "working";

  const asMade: PreviewColour = { name: usable[0].name, hex: usable[0].hex, suggested: false };
  const current = preview ?? asMade;
  const same = (a: PreviewColour | null, b: PreviewColour) => !!a && a.hex === b.hex && a.suggested === b.suggested;
  const photo = current.suggested ? null : swatches.find((s) => s.name === current.name)?.photoUrl;

  function show(c: PreviewColour) {
    // Which offered colourways shoppers look at (best-effort, never blocks).
    if (!c.suggested) {
      fetch(`/api/c/${slug}/colours`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designId, colour: c.name }),
      }).catch(() => null);
    }
    onPreview(same(c, asMade) ? null : c);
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
            className="pw-chip min-h-11! inline-flex! items-center gap-2!"
            aria-pressed={same(current, { name: s.name, hex: s.hex, suggested: false })}
            disabled={busy}
            onClick={() => show({ name: s.name, hex: s.hex, suggested: false })}
          >
            <span aria-hidden="true" className="inline-block size-4 shrink-0 rounded-full border border-line-strong" style={{ background: s.hex }} />
            {s.name}
            {i === 0 && <span className="text-muted"> (as tried on)</span>}
          </button>
        ))}
        {suggestion && (
          <button
            type="button"
            className="pw-chip min-h-11! inline-flex! items-center gap-2!"
            aria-pressed={same(current, { name: "", hex: suggestion, suggested: true })}
            disabled={busy}
            onClick={() => show({ name: suggestedName(suggestion), hex: suggestion, suggested: true })}
          >
            <span aria-hidden="true" className="inline-block size-4 shrink-0 rounded-full border border-line-strong" style={{ background: suggestion }} />
            {suggestedName(suggestion)}
          </button>
        )}
        {allowSuggestions && (
          <button
            type="button"
            className="pw-chip min-h-11! inline-flex! items-center gap-2!"
            aria-expanded={pickerOpen}
            aria-controls={`picker-${designId}`}
            disabled={preparing}
            onClick={() => setPickerOpen((o) => !o)}
          >
            <span
              aria-hidden="true"
              className="inline-block size-4 shrink-0 rounded-full border border-line-strong"
              style={{ background: "conic-gradient(#e33, #ec3, #3c5, #3be, #35e, #c3c, #e33)" }}
            />
            Suggest a colour
          </button>
        )}
      </div>
      {pickerOpen && (
        <ColourPicker
          id={`picker-${designId}`}
          start={suggestion}
          onSettle={(hex) => {
            setSuggestion(hex);
            onPreview({ name: suggestedName(hex), hex, suggested: true });
          }}
          onDone={() => setPickerOpen(false)}
        />
      )}
      {busy && (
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
            alt={`Real fabric in ${current.name}, photographed by the designer`}
            className="aspect-square w-20 rounded-md border border-line object-cover"
          />
          <figcaption className="caption">
            <strong>Real fabric in this colour</strong> ({current.name}), photographed by the designer.
          </figcaption>
        </figure>
      )}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          className={`pw-btn ${same(chosen, current) ? "pw-btn--primary" : "pw-btn--secondary"}`}
          aria-pressed={same(chosen, current)}
          onClick={() => onChoose(current)}
        >
          {same(chosen, current) && <CheckIcon />}
          This is the colour I’d buy
        </button>
        <p className="caption text-muted" aria-live="polite">
          {chosen
            ? same(chosen, current)
              ? `Saved: ${chosen.name}${chosen.suggested ? " (your suggestion: not offered yet)" : ""}. It goes with your answer and your deposit.`
              : `Your colour: ${chosen.name}${chosen.suggested ? " (your suggestion)" : ""}. Tap above to change it to ${current.name}.`
            : `Showing ${current.name}. Mark the colour you’d buy: it helps the designer decide which colours to make.`}
        </p>
      </div>
    </div>
  );
}

/**
 * "Suggest a colour": a hue wheel (angle = hue, distance from the centre = strength) and a
 * lightness slider. Big touch targets, works with a finger, a mouse or the arrow keys. The name
 * of the nearest fabric colour is always printed next to the swatch.
 */
function ColourPicker({
  id,
  start,
  onSettle,
  onDone,
}: {
  id: string;
  start: string | null;
  onSettle: (hex: string) => void;
  onDone: () => void;
}) {
  const [hsl, setHsl] = useState(() => (start ? hexToHsl(start) : { h: 350, s: 0.65, l: 0.3 }));
  const [moved, setMoved] = useState(0); // bumps on every change by the shopper, not on open
  const wheel = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const hex = hslToHex(hsl.h, hsl.s, hsl.l);
  const name = suggestedName(hex);

  // Recolour once the shopper pauses, not on every pixel of a drag.
  const settle = useRef(onSettle);
  useEffect(() => {
    settle.current = onSettle;
  });
  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => settle.current(hex), PICKER_SETTLE_MS);
    return () => clearTimeout(t);
  }, [moved, hex]);

  const update = (next: Partial<typeof hsl>) => {
    setHsl((prev) => ({ ...prev, ...next }));
    setMoved((n) => n + 1);
  };
  function fromPointer(e: React.PointerEvent) {
    const box = wheel.current!.getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    update({ h, s: Math.min(1, Math.hypot(dx, dy) / (box.width / 2)) });
  }
  function onKey(e: React.KeyboardEvent) {
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
    if (!step) return;
    e.preventDefault();
    update({ h: (hsl.h + step[0] + 360) % 360, s: Math.max(0, Math.min(1, hsl.s + step[1])) });
  }

  const rad = (hsl.h * Math.PI) / 180;
  const light = Math.round(hsl.l * 100);
  return (
    <div id={id} className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="size-12 shrink-0 rounded-md border border-line-strong" style={{ background: hex }} />
        <p className="body" aria-live="polite">
          <strong>{name}</strong>
          <span className="body-sm text-muted"> · {hex}</span>
        </p>
      </div>
      <div
        ref={wheel}
        role="slider"
        tabIndex={0}
        aria-label="Colour: arrow keys left and right change the colour, up and down change its strength"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsl.h)}
        aria-valuetext={name}
        className="relative mx-auto aspect-square w-full max-w-64 cursor-crosshair touch-none rounded-full border border-line"
        style={{
          background: `radial-gradient(closest-side, hsl(0 0% ${light}%), transparent), conic-gradient(${[0, 60, 120, 180, 240, 300, 360]
            .map((h) => `hsl(${h} 100% ${light}%)`)
            .join(", ")})`,
        }}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => dragging.current && fromPointer(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={onKey}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute size-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,.45)]"
          style={{ left: `${50 + Math.sin(rad) * hsl.s * 50}%`, top: `${50 - Math.cos(rad) * hsl.s * 50}%`, background: hex }}
        />
      </div>
      <label className="pw-field">
        <span className="pw-label">Lightness</span>
        <input
          type="range"
          min={12}
          max={88}
          value={light}
          onChange={(e) => update({ l: Number(e.target.value) / 100 })}
          className="h-11 w-full cursor-pointer"
          style={{ accentColor: hex }}
        />
      </label>
      <button type="button" className="pw-btn pw-btn--secondary" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function hexToHsl(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
