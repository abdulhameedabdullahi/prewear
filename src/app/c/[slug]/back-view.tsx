"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Loader } from "@/components/pw/brand";
import { BottomSheet } from "@/components/pw/try-on";
import { CameraIcon } from "@/components/pw/icons";
import { PhotoError, preparePhoto } from "@/lib/client/resize";
import { poseCheckPhoto, poseCheckResult } from "@/lib/client/pose";
import { SUSPECT_MESSAGE } from "@/lib/tryon/messages";
import { useRecolour } from "./colour-preview";

/** A back view's try-on, as the gallery tracks it (key `${designId}:back`). */
export type BackTryOn = {
  tryonId: string | null;
  status: "queued" | "pending" | "done" | "failed" | "suspect";
  resultUrl?: string | null;
  error?: string | null;
  mock?: boolean;
};

/** Brightness the browser asks for before upload (same as the front photo). */
const MIN_BRIGHT_P90 = 60;
/** How far a finger must travel sideways to count as a swipe, not a tap (CSS px). */
const SWIPE_PX = 40;

const post = async (url: string, body: BodyInit, json = true) => {
  const res = await fetch(url, { method: "POST", body, ...(json ? { headers: { "Content-Type": "application/json" } } : {}) });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
};

/**
 * "See the back": a real Clothsy try-on of the shopper's back photo with the designer's photo of
 * the back of the garment. Offered only on designs with a back photo, after the front is shown.
 * It costs one try-on, counted like any other. Front and back then sit on one card the shopper
 * turns over; both carry the AI label and take the same colour preview.
 */
export function BackView({
  slug,
  designId,
  designTitle,
  backGarmentUrl,
  frontUrl,
  frontColour,
  frontMock,
  previewHex,
  previewName,
  backTryon,
  hasBackPhoto,
  consent,
  onStarted,
  onBackPhoto,
}: {
  slug: string;
  designId: string;
  designTitle: string;
  backGarmentUrl: string;
  /** The front as shown now (recoloured, if a colour is previewed). */
  frontUrl: string;
  frontColour: string | null;
  frontMock: boolean;
  previewHex: string | null;
  previewName: string | null;
  backTryon: BackTryOn | undefined;
  hasBackPhoto: boolean;
  consent: { version: string; points: string[] };
  onStarted: (t: BackTryOn) => void;
  onBackPhoto: () => void;
}) {
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState<"" | "checking" | "starting">("");
  const [problems, setProblems] = useState<string[]>([]);
  // Agreed before the consent covered back photos: ask again, then send the same photo.
  const [needsConsent, setNeedsConsent] = useState<Blob | null>(null);
  const [agree, setAgree] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  async function start() {
    setBusy("starting");
    const { ok, body } = await post(
      `/api/c/${slug}/tryons`,
      JSON.stringify({ clickId: crypto.randomUUID(), designIds: [designId], side: "back" }),
    );
    setBusy("");
    const t = ok ? (body.tryons as { tryonId: string | null; status: BackTryOn["status"]; error?: string }[])[0] : null;
    if (!t) return setProblems([body.error ?? "Your back view couldn’t start. Try again in a moment."]);
    // A refusal (a cap, a check) costs nothing: say why, and keep the sheet open to try again.
    if (t.status === "failed" && !t.tryonId) return setProblems([t.error ?? "Your back view couldn’t start."]);
    setSheet(false);
    onStarted({ tryonId: t.tryonId, status: t.status, error: t.error });
  }

  async function send(blob: Blob, pose: unknown) {
    const form = new FormData();
    form.set("photo", blob, "back.jpg");
    form.set("side", "back");
    if (pose) form.set("pose", JSON.stringify(pose));
    const { ok, body } = await post(`/api/c/${slug}/photo`, form, false);
    if (!ok && body.code === "CONSENT_UPDATED") return setNeedsConsent(blob);
    if (!ok) return setProblems(body.problems ?? [body.error ?? "Upload failed. Try again."]);
    onBackPhoto();
    await start();
  }

  async function upload(file: File) {
    setProblems([]);
    setBusy("checking");
    try {
      const { blob, brightP90, width, height } = await preparePhoto(file);
      const local: string[] = [];
      if (brightP90 < MIN_BRIGHT_P90) local.push("The photo is too dark. Stand facing a window or a bright light.");
      if (height < width) local.push("Hold your phone upright so your whole body fits in the frame.");
      if (local.length) return setProblems(local);
      // Shoulders and hips from behind; no face needed. A photo that fails isn't uploaded.
      const pose = await poseCheckPhoto(blob, 12_000, "back");
      if (pose.status === "retake") return setProblems([pose.message]);
      await send(blob, pose.status === "ok" ? pose.landmarks : null);
    } catch (e) {
      setProblems([e instanceof PhotoError ? e.message : "We couldn’t read that photo. Try another one."]);
    } finally {
      setBusy((b) => (b === "checking" ? "" : b));
    }
  }

  async function acceptConsent() {
    const blob = needsConsent;
    if (!blob) return;
    setBusy("checking");
    const { ok, body } = await post(
      `/api/c/${slug}/consent`,
      JSON.stringify({ ageConfirmed: true, consent: true, consentTextVersion: consent.version }),
    );
    if (!ok) {
      setBusy("");
      return setProblems([body.error ?? "We couldn’t save that. Reload the page and try again."]);
    }
    setNeedsConsent(null);
    await send(blob, null);
    setBusy((b) => (b === "checking" ? "" : b));
  }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) upload(f);
    e.target.value = "";
  };

  if (!backTryon) {
    return (
      <>
        <button type="button" className="pw-btn pw-btn--secondary self-start" onClick={() => setSheet(true)}>
          See the back (uses 1 try-on)
        </button>
        <BottomSheet open={sheet} onClose={() => setSheet(false)} label="See the back">
          <div className="flex flex-col gap-4">
            <h3 className="h3">See the back on you</h3>
            <div className="flex gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={backGarmentUrl}
                alt={`${designTitle}, back, the designer’s photo`}
                className="aspect-[3/4] w-20 shrink-0 rounded-md border border-line object-cover"
              />
              <p className="body-sm">
                A real AI try-on of the back of this design, made from a photo of your back. It uses one of your try-ons.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="pw-label">For a good back photo</span>
              <ul className="body-sm flex list-disc flex-col gap-1 pl-5">
                <li>Stand up straight, facing away from the camera.</li>
                <li>Full body, or from the knees up, with your shoulders and hips in the frame.</li>
                <li>Good light: face a window or a bright lamp. Plain background if you can.</li>
                <li>Just you in the photo. Ask someone to take it, or use your phone’s timer.</li>
              </ul>
            </div>
            <input ref={camera} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={onFile} />
            <input ref={gallery} type="file" accept="image/jpeg,image/png" hidden onChange={onFile} />
            {needsConsent ? (
              <div className="flex flex-col gap-3 rounded-md border border-line p-3">
                <span className="pw-label">The consent now covers a photo of your back</span>
                <ul className="body-sm flex list-disc flex-col gap-1 pl-5">
                  {consent.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <label className="pw-check">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  <span>I’m 18 or older and I agree</span>
                </label>
                <button type="button" className="pw-btn pw-btn--primary" disabled={!agree || !!busy} onClick={acceptConsent}>
                  Agree and use this photo
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {hasBackPhoto && (
                  <button type="button" className="pw-btn pw-btn--primary" disabled={!!busy} onClick={start}>
                    Use the back photo I added
                  </button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="pw-btn pw-btn--secondary" disabled={!!busy} onClick={() => camera.current?.click()}>
                    <CameraIcon /> Take a photo
                  </button>
                  <button type="button" className="pw-btn pw-btn--secondary" disabled={!!busy} onClick={() => gallery.current?.click()}>
                    From gallery
                  </button>
                </div>
              </div>
            )}
            {busy && (
              <p role="status" className="body-sm flex items-center gap-2 text-muted">
                <Loader /> {busy === "checking" ? "Checking your photo…" : "Starting your back view…"}
              </p>
            )}
            {problems.length > 0 && (
              <Alert tone="warning" title="Let’s try another photo">
                <ul className="flex flex-col gap-1">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Alert>
            )}
          </div>
        </BottomSheet>
      </>
    );
  }

  if (backTryon.status === "queued" || backTryon.status === "pending") {
    return (
      <p role="status" className="body-sm flex items-center gap-2 text-muted">
        <Loader /> Making your back view. Your front view stays here meanwhile.
      </p>
    );
  }
  if (backTryon.status === "failed" || backTryon.status === "suspect") {
    return (
      <Alert tone="warning" title="We couldn’t show your back view">
        <p>
          {backTryon.status === "suspect" ? SUSPECT_MESSAGE : (backTryon.error ?? "The back view didn’t work this time.")} Your front
          view above is unchanged.
        </p>
      </Alert>
    );
  }
  return (
    <FrontBackCard
      designTitle={designTitle}
      tryonId={backTryon.tryonId}
      frontUrl={frontUrl}
      frontColour={frontColour}
      frontMock={frontMock}
      backUrl={backTryon.resultUrl ?? null}
      backMock={!!backTryon.mock}
      previewHex={previewHex}
      previewName={previewName}
    />
  );
}

/** The finished front and back, on one card: tap or swipe it, or use Front / Back. */
function FrontBackCard({
  designTitle,
  tryonId,
  frontUrl,
  frontColour,
  frontMock,
  backUrl,
  backMock,
  previewHex,
  previewName,
}: {
  designTitle: string;
  tryonId: string | null;
  frontUrl: string;
  frontColour: string | null;
  frontMock: boolean;
  backUrl: string | null;
  backMock: boolean;
  previewHex: string | null;
  previewName: string | null;
}) {
  const [side, setSide] = useState<"front" | "back">("back");
  // Before showing a real back result, look for a person in it (as for the front): the server
  // combines this with its own checks. Mock results are the garment by design and skip it.
  const [check, setCheck] = useState<"checking" | "passed" | "failed">(backMock || !backUrl ? "passed" : "checking");
  useEffect(() => {
    if (backMock || !backUrl || !tryonId) return;
    let live = true;
    poseCheckResult(backUrl).then(async (found) => {
      if (!live) return;
      if (found === null) return setCheck("passed");
      const { ok, body } = await post(`/api/tryons/${tryonId}/check`, JSON.stringify({ personFound: found.personFound, landmarks: found.landmarks }));
      if (live) setCheck(ok && body.status === "suspect" ? "failed" : "passed");
    });
    return () => {
      live = false;
    };
  }, [backMock, backUrl, tryonId]);
  // The same colour as the front, painted on the back result (on the phone, no credits).
  const recoloured = useRecolour(check === "passed" ? backUrl : null, previewHex);
  const back = recoloured.url ?? backUrl;
  const swipe = useRef<{ x: number; moved: boolean } | null>(null);

  if (!backUrl || check === "checking") {
    return (
      <p role="status" className="body-sm flex items-center gap-2 text-muted">
        <Loader /> Checking your back view…
      </p>
    );
  }
  if (check === "failed") {
    return (
      <Alert tone="warning" title="We couldn’t show your back view">
        <p>{SUSPECT_MESSAGE} Your front view above is unchanged.</p>
      </Alert>
    );
  }
  const turn = () => setSide((s) => (s === "front" ? "back" : "front"));
  const face = (which: "front" | "back") => {
    const url = which === "front" ? frontUrl : back!;
    const colour = which === "front" ? frontColour : recoloured.url ? previewName : null;
    const mock = which === "front" ? frontMock : backMock;
    return (
      <div className={`pw-figure pw-figure--34 pw-weave overflow-hidden rounded-lg pw-flip__face pw-flip__face--${which}`} aria-hidden={side !== which}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={`${colour ? "Approximate colour preview" : "AI-generated preview"}: you in the ${designTitle}, ${which}${colour ? `, in ${colour}` : ""}`}
          className="absolute inset-0 size-full object-cover"
          draggable={false}
        />
        {/* A colour preview carries both labels in its pixels; otherwise label it here. */}
        {colour ? (
          <span className="sr-only">AI-generated preview. Colour preview (approximate).</span>
        ) : (
          <span className="pw-ai">
            <i />
            AI-generated preview
          </span>
        )}
        <span className="pw-badge pw-badge--neutral absolute top-3 left-3">{which === "front" ? "Front" : "Back"}</span>
        {mock && <span className="pw-badge pw-badge--warning absolute top-3 right-3">MOCK PREVIEW</span>}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="h4" id="front-back-label">
          Front and back
        </span>
        <div className="pw-seg" role="group" aria-labelledby="front-back-label">
          {(["front", "back"] as const).map((s) => (
            <button key={s} type="button" className="min-h-11!" aria-pressed={side === s} onClick={() => setSide(s)}>
              {s === "front" ? "Front" : "Back"}
            </button>
          ))}
        </div>
      </div>
      <div
        className="pw-flip"
        data-side={side}
        onPointerDown={(e) => (swipe.current = { x: e.clientX, moved: false })}
        onPointerMove={(e) => {
          if (swipe.current && Math.abs(e.clientX - swipe.current.x) > SWIPE_PX) swipe.current.moved = true;
        }}
        onPointerUp={() => {
          // A tap or a sideways swipe both turn the card over.
          if (swipe.current) turn();
          swipe.current = null;
        }}
        onPointerCancel={() => (swipe.current = null)}
      >
        <div className="pw-flip__inner">
          {face("front")}
          {face("back")}
        </div>
      </div>
      <p className="caption text-muted" aria-live="polite">
        Showing the {side}. Tap or swipe the picture to turn it over. Both are AI-generated previews: they show the style,
        not the exact fit or fabric.
      </p>
    </div>
  );
}
