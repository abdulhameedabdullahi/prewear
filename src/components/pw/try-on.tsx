"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LockIcon } from "./icons";
import { PREVIEW_NOTE } from "@/lib/honesty";

const ROOM_LINES = [
  "Preparing your fitting room…",
  "Getting your selected look ready…",
  "Bringing the design to life…",
  "Almost ready. Your look is taking shape…",
];

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

export type RoomItem = { id: string; title: string; state: "ready" | "now" | "queued" | "failed" };

/**
 * The 10–30 s wait while a try-on is made. A tacking stitch traces the frame and the
 * headline moves through four lines, then stops. Never a percentage: the API gives none.
 * Ready designs can be opened while the rest continue.
 */
export function FittingRoom({
  items,
  garmentUrl,
  deleteOn,
  onOpen,
}: {
  items: RoomItem[];
  garmentUrl: string | null;
  deleteOn: string;
  onOpen: (id: string) => void;
}) {
  const reduced = useReducedMotion();
  const [line, setLine] = useState(0);

  useEffect(() => {
    if (reduced || line >= ROOM_LINES.length - 1) return;
    const t = setTimeout(() => setLine((l) => l + 1), 3500);
    return () => clearTimeout(t);
  }, [line, reduced]);

  return (
    <section className="pw-room max-w-none!" aria-live="polite">
      <span className="overline text-muted">Your fitting room</span>
      <h2 className="h3">{ROOM_LINES[line]}</h2>
      <div className="pw-room__frame pw-weave">
        <svg viewBox="0 0 300 400" preserveAspectRatio="none" aria-hidden="true">
          <rect x="10" y="10" width="280" height="380" rx="10" />
        </svg>
        {garmentUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={garmentUrl} alt="" className="pw-room__thumb object-cover" />
        )}
      </div>
      <ul className="pw-steps">
        {items.map((it) => (
          <li key={it.id}>
            <span
              className={`pw-dot ${it.state === "ready" ? "pw-dot--done" : it.state === "now" ? "pw-dot--now" : ""}`}
              aria-hidden="true"
            />
            {it.state === "ready" ? (
              <button type="button" onClick={() => onOpen(it.id)} className="text-left underline underline-offset-4">
                {it.title}
              </button>
            ) : (
              <span>{it.title}</span>
            )}
            <span className="text-muted">
              ·{" "}
              {it.state === "ready"
                ? "ready"
                : it.state === "now"
                  ? "fitting you now"
                  : it.state === "queued"
                    ? "in the queue"
                    : "didn’t work"}
            </span>
          </li>
        ))}
      </ul>
      <p className="body-sm flex items-center gap-2 text-muted">
        <LockIcon /> Only you can see your photo. It’s deleted on {deleteOn}.
      </p>
    </section>
  );
}

/**
 * The reveal: blur to sharp over --dur-reveal once the image loads, with the AI label
 * always on and the designer's garment one tap away.
 */
export function TryOnReveal({
  resultUrl,
  garmentUrl,
  designTitle,
  fabricUrl = null,
  mock = false,
  colourPreview = null,
}: {
  resultUrl: string;
  garmentUrl: string | null;
  /** The designer's photo of the real fabric, beside the AI preview. */
  fabricUrl?: string | null;
  designTitle: string;
  /** From the mock provider (the garment image, not a try-on): always labelled as such. */
  mock?: boolean;
  /** Set when resultUrl is a colour preview recoloured on the phone: the colourway's name. */
  colourPreview?: string | null;
}) {
  const [view, setView] = useState<"you" | "design">("you");
  const [loaded, setLoaded] = useState(false);
  const showGarment = view === "design" && garmentUrl;

  return (
    <div className="flex flex-col gap-3.5">
      <div className={`pw-reveal ${loaded || showGarment ? "is-ready" : ""}`}>
        <div className={`pw-figure pw-weave overflow-hidden ${showGarment ? "" : "pw-figure--34"}`}>
          {showGarment ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={garmentUrl} alt={`${designTitle}, the designer’s photo`} className="absolute inset-0 size-full object-cover" />
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={resultUrl}
                src={resultUrl}
                alt={
                  colourPreview
                    ? `Approximate colour preview: you in the ${designTitle} in ${colourPreview}`
                    : `AI-generated preview of you in the ${designTitle}`
                }
                className={`absolute inset-0 size-full object-cover ${colourPreview !== null ? "motion-safe:animate-[pw-fade_180ms_ease-out]" : ""}`}
                onLoad={() => setLoaded(true)}
                ref={(el) => {
                  if (el?.complete) setLoaded(true);
                }}
              />
              {colourPreview ? (
                // A colour preview carries both labels in its own pixels (lib/client/segment.ts),
                // so they stay on it however it is saved; not repeated on top.
                <span className="sr-only">AI-generated preview. Colour preview (approximate).</span>
              ) : (
                <span className="pw-ai">
                  <i />
                  AI-generated preview
                </span>
              )}
              {mock && <span className="pw-badge pw-badge--warning absolute top-3 right-3">MOCK PREVIEW</span>}
            </>
          )}
        </div>
      </div>
      <div className="flex items-start gap-3">
        <p className="caption flex-1 text-muted">{PREVIEW_NOTE}</p>
        {fabricUrl && (
          <figure className="flex w-24 shrink-0 flex-col gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fabricUrl}
              alt={`Real fabric of the ${designTitle}, photographed by the designer`}
              className="aspect-square w-full rounded-md border border-line object-cover"
            />
            <figcaption className="caption font-semibold">Real fabric</figcaption>
          </figure>
        )}
      </div>
      {garmentUrl && (
        <div className="pw-seg self-start" role="group" aria-label="Compare">
          <button type="button" aria-pressed={view === "you"} onClick={() => setView("you")}>
            You in it
          </button>
          <button type="button" aria-pressed={view === "design"} onClick={() => setView("design")}>
            The design
          </button>
        </div>
      )}
    </div>
  );
}

/** Bottom sheet on a native <dialog>: focus trap, Esc to close, shadow-float. */
export function BottomSheet({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 mx-auto mt-auto max-h-[90dvh] w-full max-w-[480px] overflow-y-auto rounded-t-lg border border-line bg-raised p-0 text-ink shadow-[var(--shadow-float)] backdrop:bg-[rgb(37_33_31/0.45)]"
    >
      <div className="flex flex-col gap-5 p-4 pb-6">{children}</div>
    </dialog>
  );
}
