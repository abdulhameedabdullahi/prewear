"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { seededOrder } from "@/lib/shuffle";
import { sizeChoices } from "@/lib/sizes";
import {
  AUDIENCE_FILTERS,
  FILTER_LABEL,
  filterDesigns,
  isAudienceFilter,
  needsAudienceFilter,
  type Audience,
  type AudienceFilter,
} from "@/lib/audience";
import { CAP_MESSAGES } from "@/lib/tryon/caps";
import {
  CONCEPT_DESIGN_LABEL,
  MEASUREMENTS_NOTE,
  PREVIEW_NOTE,
  REAL_USE_DEPOSIT,
  SAMPLE_MODEL_LABEL,
  SIMULATED_DEPOSIT,
} from "@/lib/honesty";
import { formatNaira } from "@/lib/format";
import { PhotoError, preparePhoto } from "@/lib/client/resize";
import { poseCheckPhoto, poseCheckResult, preloadPose } from "@/lib/client/pose";
import { SUSPECT_MESSAGE } from "@/lib/tryon/messages";
import { Alert, Loader } from "@/components/pw/brand";
import { BottomSheet, FittingRoom, TryOnReveal, type RoomItem } from "@/components/pw/try-on";
import { ShareLook } from "./share-look";
import { ColourPreview, useRecolour, type ChosenColour, type PreviewColour, type Swatch } from "./colour-preview";
import { BackView } from "./back-view";
import { preloadColourModel } from "@/lib/client/segment";
import {
  CalendarIcon,
  CameraIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  ImageIcon,
  LockIcon,
  MessageIcon,
  SendIcon,
  TrashIcon,
} from "@/components/pw/icons";

export type PublicDesign = {
  id: string;
  label: string;
  title: string;
  description: string | null;
  /** Who it is for; the "Show me" filter uses it. */
  audience: Audience;
  priceNgn: number;
  depositNgn: number;
  colourways: string[];
  /** Per colourway: its colour for the on-phone preview and an optional real photo. */
  swatches: Swatch[];
  /** A multi-colour print: the colour preview is only a rough guide. */
  patterned: boolean;
  /** Shoppers may suggest (and mark) a colour it isn't offered in. */
  allowSuggestions: boolean;
  sizes: string[];
  allowsCustom: boolean;
  garmentUrl: string | null;
  /** The designer's close-up of the real fabric, if they added one. */
  fabricUrl: string | null;
  /** The designer's photo of the back of the garment; null: no back view for this design. */
  backGarmentUrl: string | null;
};

export type SampleModel = { id: string; name: string; url: string };

type Props = {
  slug: string;
  brand: string;
  title: string;
  status: "draft" | "live" | "closed";
  depositPct: number;
  designs: PublicDesign[];
  samples: SampleModel[];
  consent: { version: string; points: string[]; deleteOn: string };
  designerWhatsapp: string | null;
};

type Step = "intro" | "consent" | "before" | "size" | "photo" | "gallery";
type TryOnState = {
  tryonId: string | null;
  status: "queued" | "pending" | "done" | "failed" | "suspect";
  resultUrl?: string | null;
  error?: string | null;
  errorCode?: string | null;
  /** While queued: how many are ahead and about how long until it starts. */
  queue?: { position: number; etaSeconds: number } | null;
  /** From the mock provider: shown with a MOCK PREVIEW label. */
  mock?: boolean;
};

/** The reservation sheet's value for "the colour I suggested". */
const SUGGESTED = "__suggested";

const api = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
};

const no = (n: number, of: number) => `No. ${String(n).padStart(2, "0")} / ${String(of).padStart(2, "0")}`;

/**
 * This browser's shuffle seed, made once and kept, so its design order is stable across reloads.
 * "" on the server and during hydration: the designer's own order.
 */
const SEED_KEY = "pw-order-seed";
const JUDGE_KEY = "pw-judge-code";
function readSeed() {
  try {
    let seed = localStorage.getItem(SEED_KEY);
    if (!seed) {
      seed = crypto.randomUUID();
      localStorage.setItem(SEED_KEY, seed);
    }
    return seed;
  } catch {
    return "";
  }
}
const noSubscribe = () => () => {};

/**
 * The shopper's "Show me" filter, remembered for this browser tab (sessionStorage), so a reload
 * keeps it. "all" on the server and during hydration.
 */
const AUDIENCE_EVENT = "pw-audience";
const audienceKey = (slug: string) => `pw-audience:${slug}`;
function readAudience(slug: string): AudienceFilter {
  try {
    const v = sessionStorage.getItem(audienceKey(slug));
    return isAudienceFilter(v) ? v : "all";
  } catch {
    return "all";
  }
}
function writeAudience(slug: string, filter: AudienceFilter) {
  try {
    sessionStorage.setItem(audienceKey(slug), filter);
  } catch {
    // Private mode without storage: the filter still works for this page view.
  }
  window.dispatchEvent(new Event(AUDIENCE_EVENT));
}
function subscribeAudience(onChange: () => void) {
  window.addEventListener(AUDIENCE_EVENT, onChange);
  return () => window.removeEventListener(AUDIENCE_EVENT, onChange);
}

export function CustomerFlow(allProps: Props) {
  // From the "before" question on, each shopper sees the designs in their own random order, so
  // the position on screen doesn't sway the answers. The intro keeps the designer's order.
  const seed = useSyncExternalStore(noSubscribe, readSeed, () => "");
  // "Show me: Women's · Men's · All", only when the campaign has designs for more than one audience.
  // Only the designs it leaves are answered, tried on and shown.
  const showFilter = needsAudienceFilter(allProps.designs);
  const audience = useSyncExternalStore(subscribeAudience, () => readAudience(allProps.slug), () => "all" as const);
  const shown = (filter: AudienceFilter) => (showFilter ? filterDesigns(allProps.designs, filter) : allProps.designs);
  const props = { ...allProps, designs: seededOrder(shown(audience), seed) };
  const [step, setStep] = useState<Step>("intro");
  // Keyed by design id; a back view by `${designId}:back`.
  const [tryons, setTryons] = useState<Record<string, TryOnState>>({});
  const [hasBackPhoto, setHasBackPhoto] = useState(false);
  const [credits, setCredits] = useState<{ low: boolean; stopped: boolean }>({ low: false, stopped: false });
  const [judge, setJudge] = useState<"off" | "on" | "refused">("off");
  // The size the shopper says they usually wear (optional; never guessed from the photo).
  const [usualSize, setUsualSize] = useState<string | null>(null);

  // Judge mode: a ?judge=<code> link. The code is taken out of the address bar straight away (so
  // it isn't shared by copying the link) and sent once this browser has a shopper session.
  async function sendJudgeCode() {
    const code = sessionStorage.getItem(JUDGE_KEY);
    if (!code) return;
    const { ok } = await api(`/api/c/${props.slug}/judge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    sessionStorage.removeItem(JUDGE_KEY);
    setJudge(ok ? "on" : "refused");
  }

  // Resume after reload: skip consent/photo if this browser already did them.
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("judge");
    if (code) {
      sessionStorage.setItem(JUDGE_KEY, code);
      url.searchParams.delete("judge");
      window.history.replaceState(null, "", url);
    }
    api(`/api/c/${props.slug}/me`).then(({ body }) => {
      if (body.credits) setCredits(body.credits);
      if (body.judge) setJudge("on");
      if (body.usualSize) setUsualSize(body.usualSize);
      if (body.consented) sendJudgeCode();
      // Back views already made (or on their way) come back after a reload; none is started here.
      if (body.hasBackPhoto) setHasBackPhoto(true);
      if (body.backTryons?.length) {
        setTryons((prev) => ({
          ...prev,
          ...Object.fromEntries(
            (body.backTryons as { designId: string; tryonId: string; status: TryOnState["status"] }[]).map((t) => [
              `${t.designId}:back`,
              { tryonId: t.tryonId, status: t.status },
            ]),
          ),
        }));
      }
      if (body.frontTryons?.length) {
        setTryons((prev) => ({
          ...prev,
          ...Object.fromEntries(
            (body.frontTryons as { designId: string; tryonId: string; status: TryOnState["status"] }[]).map((t) => [
              t.designId,
              { tryonId: t.tryonId, status: t.status },
            ]),
          ),
        }));
      }
      if (body.hasPhoto) setStep("gallery");
      else if (body.consented) setStep(body.beforeDone ? "photo" : "before");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.slug]);

  // One design at a time: the shopper chooses a design and asks for it, so Clothsy gets one
  // start, one garment and one result to poll, and all the attention goes to that one image.
  async function tryOn(designId: string) {
    setTryons((prev) => ({ ...prev, [designId]: { tryonId: null, status: "queued" } }));
    // One id per tap: the server derives the Idempotency-Key from it. A design already tried on
    // comes straight back from the cache; a failed one is tried again.
    const { ok, body } = await api(`/api/c/${props.slug}/tryons`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clickId: crypto.randomUUID(), designIds: [designId] }),
    });
    const t = ok
      ? (body.tryons as { designId: string; tryonId: string | null; status: TryOnState["status"]; error?: string; code?: string }[])[0]
      : undefined;
    if (!t) {
      setTryons((prev) => ({ ...prev, [designId]: { tryonId: null, status: "failed", error: body.error } }));
      return;
    }
    // While they wait, fetch the colour preview's model if this design offers it.
    const waiting = t.status !== "done" && t.status !== "failed";
    const colours = props.designs.find((d) => d.id === designId)?.swatches.filter((c) => c.hex).length ?? 0;
    if (waiting && colours >= 2) preloadColourModel();
    setTryons((prev) => ({ ...prev, [designId]: { tryonId: t.tryonId, status: t.status, error: t.error, errorCode: t.code } }));
  }

  function changeAudience(filter: AudienceFilter) {
    writeAudience(props.slug, filter);
  }

  if (props.status === "closed") {
    return (
      <section className="pw-card">
        <div className="pw-card__body gap-3! p-6!">
          <span className="overline text-muted">{props.brand}</span>
          <h1 className="h2">{props.title}</h1>
          <p className="body text-muted">This campaign has closed. Thank you for your interest in {props.brand}.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {step === "intro" ? (
        <header className="flex flex-col gap-3 pt-6">
          <span className="overline text-muted">{props.brand}</span>
          <h1 className="font-display text-[44px]/[48px] font-normal tracking-[-0.015em] sm:text-[56px]/[60px]">
            {props.title}
          </h1>
          <span aria-hidden="true" className="pw-stitch w-24" style={{ color: "var(--campaign-accent)" }} />
        </header>
      ) : (
        <header className="flex flex-col gap-1">
          <span className="overline text-muted">{props.brand}</span>
          <p className="title">{props.title}</p>
        </header>
      )}

      {showFilter && <AudiencePicker value={audience} onChange={changeAudience} />}
      {step === "intro" && <Intro {...allProps} designs={shown(audience)} onStart={() => setStep("consent")} />}
      {judge === "on" && (
        <Alert tone="info" title="Judge mode">
          <p>Per-shopper try-on limits are lifted for this session.</p>
        </Alert>
      )}
      {judge === "refused" && (
        <Alert tone="error" title="Judge mode not on">
          <p>That judge code wasn’t accepted. The usual try-on limits apply.</p>
        </Alert>
      )}
      {step !== "intro" && credits.stopped ? (
        <Alert tone="warning" title="Try-ons paused">
          <p>{CAP_MESSAGES.CREDIT_STOP}</p>
        </Alert>
      ) : (
        step !== "intro" &&
        credits.low && (
          <Alert tone="info" title="Demo credits running low">
            <p>Try-ons may pause soon. Everything else keeps working.</p>
          </Alert>
        )
      )}

      {step === "consent" && (
        <Consent
          {...props}
          onDone={() => {
            sendJudgeCode();
            setStep("before");
          }}
        />
      )}
      {step === "before" && (
        <BeforeStep {...props} onDone={() => setStep(sizeChoices(props.designs.map((d) => d.sizes)).length ? "size" : "photo")} />
      )}
      {step === "size" && (
        <SizeStep
          {...props}
          current={usualSize}
          onDone={(size) => {
            if (size) setUsualSize(size);
            setStep("photo");
          }}
        />
      )}
      {step === "photo" && <PhotoStep {...props} onDone={() => setStep("gallery")} />}
      {step === "gallery" && (
        <Gallery
          {...props}
          tryons={tryons}
          setTryons={setTryons}
          onTryOn={tryOn}
          usualSize={usualSize}
          hasBackPhoto={hasBackPhoto}
          onBackPhoto={() => setHasBackPhoto(true)}
          onReplacePhoto={() => {
            // Every photo, front and back, and every preview were deleted.
            setTryons({});
            setHasBackPhoto(false);
            setStep("photo");
          }}
        />
      )}
    </div>
  );
}

function AudiencePicker({ value, onChange }: { value: AudienceFilter; onChange: (f: AudienceFilter) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="body-sm font-semibold" id="audience-label">
        Show me:
      </span>
      <div className="pw-seg" role="group" aria-labelledby="audience-label">
        {AUDIENCE_FILTERS.map((f) => (
          <button key={f} type="button" className="min-h-11!" aria-pressed={value === f} onClick={() => onChange(f)}>
            {FILTER_LABEL[f]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Intro({ designs, depositPct, onStart }: Props & { onStart: () => void }) {
  return (
    <>
      <p className="body-lg text-muted">
        These designs aren&apos;t made yet. See each one on you, say what you&apos;d buy, and reserve yours with a
        refundable {depositPct}% deposit.
      </p>
      <p className="title">See it on your own body, in your own size, before it&apos;s made.</p>
      <p className="body-sm flex items-center gap-2">
        <span className="pw-badge pw-badge--info">Test mode</span>
        {SIMULATED_DEPOSIT}.
      </p>
      <ul className="grid grid-cols-2 gap-4">
        {designs.map((d, i) => {
          const sizes = d.sizes.length > 1 ? `${d.sizes[0]}–${d.sizes[d.sizes.length - 1]}` : d.sizes[0];
          const meta = [
            d.colourways.length ? `${d.colourways.length} colour${d.colourways.length === 1 ? "" : "s"}` : null,
            sizes,
            d.allowsCustom ? "Made to measure" : null,
          ].filter(Boolean);
          return (
            <li key={d.id} className="pw-card flex flex-col">
              <div className="pw-figure pw-weave">
                {d.garmentUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.garmentUrl} alt={d.title} className="absolute inset-0 size-full object-cover" />
                )}
                <span className="pw-badge pw-badge--neutral absolute top-2 left-2">{CONCEPT_DESIGN_LABEL}</span>
              </div>
              <div className="pw-card__body flex-1">
                <span className="collection-no text-gold-text">{no(i + 1, designs.length)}</span>
                <h2 className="title">{d.title}</h2>
                {meta.length > 0 && <p className="body-sm text-muted">{meta.join(" · ")}</p>}
                <p className="pw-price mt-auto">{formatNaira(d.priceNgn)}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <button className="pw-btn pw-btn--primary pw-btn--block sticky bottom-4 shadow-[var(--shadow-float)]" onClick={onStart}>
        See them on you
      </button>
    </>
  );
}

// One icon per consent point, in the order lib/consent.ts writes them.
const consentIcons = [EyeIcon, SendIcon, ImageIcon, LockIcon, CalendarIcon];

function Consent({ slug, consent, onDone }: Props & { onDone: () => void }) {
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    const { ok, body } = await api(`/api/c/${slug}/consent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ageConfirmed: adult, consent: agree, consentTextVersion: consent.version }),
    });
    setBusy(false);
    if (!ok) return setError(body.error ?? "We couldn’t save your answer. Try again.");
    onDone();
  }

  return (
    <section className="pw-card" aria-labelledby="consent-title">
      <div className="pw-card__body gap-4! p-6!">
        <span className="overline text-muted">Before you upload</span>
        <h2 id="consent-title" className="h2">
          Your photo stays yours.
        </h2>
        <ul className="flex flex-col gap-3.5">
          {consent.points.map((p, i) => {
            const Icon = consentIcons[i] ?? LockIcon;
            return (
              <li key={p} className="body flex items-start gap-3">
                <span className="mt-0.5 text-accent">
                  <Icon />
                </span>
                <span>{p}</span>
              </li>
            );
          })}
        </ul>
        <span aria-hidden="true" className="pw-stitch pw-stitch--line" />
        <label className="pw-check">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>I’m 18 or older</span>
        </label>
        <label className="pw-check">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I agree to my photo being used this way</span>
        </label>
        <button
          className="pw-btn pw-btn--primary pw-btn--block"
          disabled={!adult || !agree || busy}
          aria-busy={busy}
          onClick={submit}
        >
          {busy && <Loader />}
          Continue
        </button>
        {(!adult || !agree) && <p className="caption text-center text-muted">Tick both boxes to continue.</p>}
        {error && (
          <Alert tone="error" title="Your answer wasn’t saved">
            <p>{error}</p>
          </Alert>
        )}
      </div>
    </section>
  );
}

type BeforeChoice = "yes" | "maybe" | "no";
const beforeLabel: Record<BeforeChoice, string> = { yes: "Yes", maybe: "Maybe", no: "No" };

/**
 * "Sample vs. you": one quick answer per design from the designer's own photo, before the try-on,
 * so the report can show whether seeing themselves in it changed shoppers' minds. Answered once
 * and never shown again; unanswered designs count as skipped.
 */
function BeforeStep({ slug, designs, onDone }: Props & { onDone: () => void }) {
  const [answers, setAnswers] = useState<Record<string, BeforeChoice>>({});
  const [busy, setBusy] = useState(false);

  async function finish(skip: boolean) {
    setBusy(true);
    // Saving is best-effort: a lost answer must never block the try-on.
    await api(`/api/c/${slug}/before`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: designs.map((d) => ({ designId: d.id, choice: skip ? null : (answers[d.id] ?? null) })) }),
    }).catch(() => null);
    onDone();
  }

  const answered = Object.keys(answers).length;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="before-title">
      <div className="flex flex-col gap-1.5">
        <span className="overline text-muted">Quick question · before you try them on</span>
        <h2 id="before-title" className="h2">
          From this photo, would you buy it?
        </h2>
        <p className="body text-muted">One tap each. There are no wrong answers.</p>
      </div>
      <ul className="flex flex-col gap-3">
        {designs.map((d) => (
          <li key={d.id} className="pw-card">
            <div className="flex items-center gap-3 p-3">
              {d.garmentUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.garmentUrl} alt={`${d.title}, the designer’s photo`} className="aspect-[4/5] w-20 shrink-0 rounded-sm object-cover" />
              ) : (
                <div className="pw-weave aspect-[4/5] w-20 shrink-0 rounded-sm" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-col">
                  <h3 className="title">{d.title}</h3>
                  <span className="body-sm text-muted">
                    {formatNaira(d.priceNgn)} · {CONCEPT_DESIGN_LABEL}
                  </span>
                </div>
                <div className="pw-seg w-full" role="group" aria-label={`Would you buy ${d.title}?`}>
                  {(Object.keys(beforeLabel) as BeforeChoice[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="min-h-11! flex-1"
                      aria-pressed={answers[d.id] === c}
                      onClick={() => setAnswers((prev) => ({ ...prev, [d.id]: c }))}
                    >
                      {beforeLabel[c]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="sticky bottom-4 flex flex-col gap-2">
        <button
          className="pw-btn pw-btn--primary pw-btn--block shadow-[var(--shadow-float)]"
          disabled={busy}
          aria-busy={busy}
          onClick={() => finish(false)}
        >
          {busy && <Loader />}
          {answered === designs.length ? "Continue" : `Continue (${answered} of ${designs.length} answered)`}
        </button>
      </div>
      <button className="pw-btn pw-btn--tertiary self-center" disabled={busy} onClick={() => finish(true)}>
        Skip
      </button>
    </section>
  );
}

/**
 * "What size do you usually wear?" Optional and skippable, from the designer's own size list. We
 * never guess size or body shape from the photo, and no measurement is taken from any image.
 */
function SizeStep({ slug, brand, designs, current, onDone }: Props & { current: string | null; onDone: (size: string | null) => void }) {
  const choices = sizeChoices(designs.map((d) => d.sizes));
  const [size, setSize] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    // Best-effort: a lost answer must never block the try-on.
    await api(`/api/c/${slug}/size`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ size }),
    }).catch(() => null);
    onDone(size);
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="size-title">
      <div className="flex flex-col gap-1.5">
        <span className="overline text-muted">Optional · your size</span>
        <h2 id="size-title" className="h2">
          What size do you usually wear?
        </h2>
        <p className="body text-muted">
          It helps {brand} cut the right sizes. We never guess your size or shape from your photo.
        </p>
      </div>
      <div className="pw-chips" role="group" aria-labelledby="size-title">
        {choices.map((c) => (
          <button key={c} type="button" className="pw-chip min-h-11!" aria-pressed={size === c} onClick={() => setSize(c)}>
            {c}
          </button>
        ))}
      </div>
      <button className="pw-btn pw-btn--primary pw-btn--block" disabled={busy || !size} aria-busy={busy} onClick={save}>
        {busy && <Loader />}
        Continue
      </button>
      <button className="pw-btn pw-btn--tertiary self-center" disabled={busy} onClick={() => onDone(null)}>
        Skip
      </button>
    </section>
  );
}

/** Same as THRESHOLDS.minBrightP90 (lib/tryon/checks.ts, server-only): even the brightest tenth of the photo is dark. */
const BROWSER_MIN_BRIGHT_P90 = 60;

function PhotoStep({ slug, samples, consent, onDone }: Props & { onDone: () => void }) {
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // The in-browser body check: loads while the shopper reads this step. If it can't load,
  // the server's checks still run and we say so.
  const [bodyCheck, setBodyCheck] = useState<"loading" | "ready" | "unavailable">("loading");
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    preloadPose().then((ok) => live && setBodyCheck(ok ? "ready" : "unavailable"));
    return () => {
      live = false;
    };
  }, []);

  async function upload(file: File) {
    const submittedAt = Date.now(); // latency stage "submitted"
    setProblems([]);
    setBusy(true);
    try {
      const { blob, brightP90, width, height } = await preparePhoto(file);
      const local: string[] = [];
      if (brightP90 < BROWSER_MIN_BRIGHT_P90) local.push("The photo is too dark. Stand facing a window or a bright light.");
      if (height < width) local.push("Hold your phone upright so your whole body fits in the frame.");
      if (local.length) return setProblems(local);

      // One person, shoulders and hips in view. A photo that fails isn't uploaded at all.
      const pose = await poseCheckPhoto(blob);
      if (pose.status === "retake") return setProblems([pose.message]);
      if (pose.status === "unavailable") setBodyCheck("unavailable");

      const form = new FormData();
      form.set("photo", blob, "photo.jpg");
      form.set("submittedAt", String(submittedAt));
      // Body landmarks only (33 points), so the server can find the body in each result.
      if (pose.status === "ok") form.set("pose", JSON.stringify(pose.landmarks));
      form.set("sentAt", String(Date.now()));
      const { ok, body } = await api(`/api/c/${slug}/photo`, { method: "POST", body: form });
      if (!ok) return setProblems(body.problems ?? [body.error ?? "Upload failed. Try again."]);
      onDone();
    } catch (e) {
      setProblems([e instanceof PhotoError ? e.message : "We couldn’t read that photo. Try another one."]);
    } finally {
      setBusy(false);
    }
  }

  async function pickSample(id: string) {
    setBusy(true);
    const { ok, body } = await api(`/api/c/${slug}/photo`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ samplePhotoId: id }),
    });
    setBusy(false);
    if (!ok) return setProblems([body.error ?? "We couldn’t use that sample. Try another one."]);
    onDone();
  }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) upload(f);
    e.target.value = "";
  };

  return (
    <section className="flex flex-col gap-5">
      <h2 className="h2">Add one photo of you.</h2>
      <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="user" hidden onChange={onFile} />
      <input ref={galleryRef} type="file" accept="image/jpeg,image/png" hidden onChange={onFile} />
      <div className="pw-upload gap-3!">
        <span className="text-accent">
          <CameraIcon />
        </span>
        <span className="h4">Add a photo of you</span>
        <span className="body-sm text-muted">
          Just you, standing, full body or from the knees up. Face a window or bright light, plain background if you
          can. JPG or PNG.
        </span>
        <div className="grid w-full grid-cols-2 gap-2">
          <button className="pw-btn pw-btn--secondary" disabled={busy} onClick={() => cameraRef.current?.click()}>
            Take a photo
          </button>
          <button className="pw-btn pw-btn--secondary" disabled={busy} onClick={() => galleryRef.current?.click()}>
            From gallery
          </button>
        </div>
        {busy && (
          <p role="status" className="body-sm flex items-center gap-2 text-muted">
            <Loader /> Checking your photo…
          </p>
        )}
        {bodyCheck === "unavailable" && (
          <p className="body-sm text-muted">
            The body check couldn’t load on this device, so we’ll check your photo on our server instead.
          </p>
        )}
      </div>
      {problems.length > 0 && (
        <Alert tone="warning" title="Let’s try another photo">
          <ul className="flex flex-col gap-1">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      )}
      <p className="body-sm flex items-center gap-2 text-muted">
        <LockIcon /> Only you can see your photo. It’s deleted on {consent.deleteOn}.
      </p>
      {samples.length > 0 && (
        <div className="flex flex-col gap-3">
          <span aria-hidden="true" className="pw-stitch pw-stitch--line" />
          <span className="overline text-muted">Or use a sample model</span>
          <p className="body-sm text-muted">For the demo. No try-on credits are used.</p>
          <div className="grid grid-cols-3 gap-2">
            {samples.map((s) => (
              <button
                key={s.id}
                disabled={busy}
                onClick={() => pickSample(s.id)}
                className="caption flex flex-col gap-1 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-45"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={`${SAMPLE_MODEL_LABEL}: ${s.name}`} className="aspect-[3/4] w-full rounded-lg object-cover" />
                {s.name}
                <span className="text-muted">{SAMPLE_MODEL_LABEL}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function Gallery({
  slug,
  designs,
  tryons,
  setTryons,
  designerWhatsapp,
  brand,
  depositPct,
  consent,
  onReplacePhoto,
  onTryOn,
  usualSize,
  hasBackPhoto,
  onBackPhoto,
}: Props & {
  tryons: Record<string, TryOnState>;
  setTryons: React.Dispatch<React.SetStateAction<Record<string, TryOnState>>>;
  onTryOn: (designId: string) => void;
  onReplacePhoto: () => void;
  usualSize: string | null;
  hasBackPhoto: boolean;
  onBackPhoto: () => void;
}) {
  const [rawIndex, setIndex] = useState(0);
  // The "Show me" filter can shorten the list while a later design is open.
  const index = Math.min(rawIndex, Math.max(0, designs.length - 1));
  const design = designs[index];

  // Poll every 3 s while any try-on is pending. Each finishes independently. Try-ons that were
  // already done (cache hit after a reload) arrive without a result URL, so fetch those once,
  // straight away.
  useEffect(() => {
    const needsUrl = ([, t]: [string, TryOnState]) => t.status === "done" && !t.resultUrl;
    const waiting = (t: TryOnState) => t.status === "pending" || t.status === "queued";
    const pending = Object.entries(tryons).filter((e) => e[1].tryonId && (waiting(e[1]) || needsUrl(e)));
    if (!pending.length) return;
    // Clothsy recommends polling every 2–3 s.
    const delay = pending.every(needsUrl) ? 0 : 2500;
    let cancelled = false; // the photo may be replaced while a check is in flight
    const timer = setTimeout(async () => {
      const updates = await Promise.all(
        pending.map(async ([designId, t]) => {
          const { ok, body } = await api(`/api/tryons/${t.tryonId}`);
          if (ok)
            return [
              designId,
              { ...t, status: body.status, resultUrl: body.resultUrl, error: body.error, errorCode: body.errorCode, mock: body.mock, queue: body.queue },
            ] as const;
          // A pending one just tries again next round; a finished one would loop, so stop and say so.
          return [designId, t.status === "done" ? { ...t, status: "failed", error: "Your preview didn’t load. Refresh the page to try again." } : t] as const;
        }),
      );
      if (!cancelled) setTryons((prev) => ({ ...prev, ...Object.fromEntries(updates) }));
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tryons, setTryons]);

  // Only designs the shopper asked for: the others haven't been tried on.
  const roomItems: RoomItem[] = designs.filter((d) => tryons[d.id]).map((d) => ({
    id: d.id,
    title: d.title,
    state:
      tryons[d.id]?.status === "done"
        ? "ready"
        : ["failed", "suspect"].includes(tryons[d.id]?.status ?? "")
          ? "failed"
          : tryons[d.id]?.status === "queued"
            ? "queued"
            : "now",
  }));
  const ready = roomItems.filter((r) => r.state === "ready").length;
  // A front try-on on its way: others wait for it, one image at a time.
  const busy = designs.some((d) => ["queued", "pending"].includes(tryons[d.id]?.status ?? ""));

  return (
    <section className="flex flex-col gap-4">
      <p className="sr-only" role="status" aria-live="polite">
        {ready} {ready === 1 ? "look" : "looks"} ready
      </p>
      {design && (
        <DesignCard
          key={design.id}
          slug={slug}
          brand={brand}
          depositPct={depositPct}
          design={design}
          tryon={tryons[design.id]}
          onTryOn={() => onTryOn(design.id)}
          busy={busy}
          backTryon={tryons[`${design.id}:back`]}
          onBackStarted={(t) => setTryons((prev) => ({ ...prev, [`${design.id}:back`]: t }))}
          hasBackPhoto={hasBackPhoto}
          onBackPhoto={onBackPhoto}
          consent={consent}
          position={index + 1}
          total={designs.length}
          roomItems={roomItems}
          deleteOn={consent.deleteOn}
          usualSize={usualSize}
          onOpen={(id) => setIndex(designs.findIndex((d) => d.id === id))}
          onPrev={index > 0 ? () => setIndex(index - 1) : undefined}
          onNext={index < designs.length - 1 ? () => setIndex(index + 1) : undefined}
        />
      )}
      <ReplacePhoto slug={slug} onReplaced={onReplacePhoto} />
      {designerWhatsapp && (
        <a
          className="pw-btn pw-btn--tertiary self-center"
          href={`https://wa.me/${designerWhatsapp.replace(/\D/g, "")}`}
        >
          <MessageIcon /> Questions? WhatsApp {brand}
        </a>
      )}
    </section>
  );
}

/**
 * Swap in a different photo: deletes the current photo and every preview made from it, then goes
 * back to the upload step. Asks first, because the deletion can't be undone.
 */
function ReplacePhoto({ slug, onReplaced }: { slug: string; onReplaced: () => void }) {
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "error">("idle");

  async function replace() {
    setState("busy");
    const { ok } = await api(`/api/c/${slug}/photo`, { method: "DELETE" });
    if (!ok) return setState("error");
    onReplaced();
  }

  if (state === "idle") {
    return (
      <button className="pw-btn pw-btn--tertiary self-center" onClick={() => setState("confirm")}>
        <CameraIcon /> Use a different photo
      </button>
    );
  }
  return (
    <div className="pw-card">
      <div className="pw-card__body gap-3! p-5!">
        <p className="body">
          We’ll delete this photo and every preview made from it, then you can add a new one. This can’t be undone.
        </p>
        {state === "error" && (
          <Alert tone="error" title="Your photo wasn’t deleted">
            <p>Nothing was removed. Check your connection and try again.</p>
          </Alert>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button className="pw-btn pw-btn--secondary" onClick={() => setState("idle")} disabled={state === "busy"}>
            Keep this photo
          </button>
          <button
            className="pw-btn pw-btn--destructive"
            onClick={replace}
            disabled={state === "busy"}
            aria-busy={state === "busy"}
          >
            {state === "busy" ? <Loader /> : <TrashIcon />}
            Delete and replace
          </button>
        </div>
      </div>
    </div>
  );
}

/** Starts a try-on of this one design. Waits while another design's try-on is on its way. */
function TryOnButton({ label, busy, onTryOn }: { label: string; busy: boolean; onTryOn: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <button className="pw-btn pw-btn--primary pw-btn--block" onClick={onTryOn} disabled={busy}>
        {label}
      </button>
      <p className="body-sm text-center text-muted">
        {busy ? "Your other look is still being made. You can try this one when it’s ready." : "Uses 1 try-on. One design at a time."}
      </p>
    </div>
  );
}

type Choice = "buy" | "maybe" | "no";
const reactionLabel: Record<Choice, string> = { buy: "I’d buy this", maybe: "Maybe", no: "Not for me" };

/** "I'd buy this" is the only primary; the chosen answer keeps its fill and shows a check. */
function ReactionButton({ choice, current, onPick }: { choice: Choice; current: Choice | null; onPick: (c: Choice) => void }) {
  return (
    <button
      onClick={() => onPick(choice)}
      aria-pressed={current === choice}
      className={`pw-btn ${choice === "buy" ? "pw-btn--primary pw-btn--block" : "pw-btn--secondary"}`}
    >
      {current === choice && <CheckIcon />}
      {reactionLabel[choice]}
    </button>
  );
}

function DesignCard({
  slug,
  brand,
  depositPct,
  design,
  tryon,
  position,
  total,
  roomItems,
  deleteOn,
  usualSize,
  onOpen,
  onPrev,
  onNext,
  backTryon,
  onBackStarted,
  hasBackPhoto,
  onBackPhoto,
  consent,
  onTryOn,
  busy,
}: {
  onTryOn: () => void;
  /** Another design's try-on is on its way: this one waits. */
  busy: boolean;
  backTryon: TryOnState | undefined;
  onBackStarted: (t: TryOnState) => void;
  hasBackPhoto: boolean;
  onBackPhoto: () => void;
  consent: Props["consent"];
  slug: string;
  brand: string;
  depositPct: number;
  design: PublicDesign;
  tryon?: TryOnState;
  position: number;
  total: number;
  roomItems: RoomItem[];
  deleteOn: string;
  usualSize: string | null;
  onOpen: (id: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const [choice, setChoice] = useState<Choice | null>(null);
  // Exposure: this shopper saw this design (best-effort, once per design per shopper).
  useEffect(() => {
    api(`/api/c/${slug}/views`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ designIds: [design.id] }),
    }).catch(() => null);
  }, [slug, design.id]);
  // The reservation's colour: a colourway's name, or SUGGESTED for the colour they suggested.
  const [colour, setColour] = useState(design.colourways[0] ?? "");
  // The colour previewed on their try-on (null: as made), and "This is the colour I'd buy".
  const [preview, setPreview] = useState<PreviewColour | null>(null);
  const [chosen, setChosen] = useState<ChosenColour | null>(null);
  // Starts on the size the shopper said they wear, when this design comes in it.
  const [size, setSize] = useState(
    design.sizes.find((s) => s.toLowerCase() === usualSize?.toLowerCase()) ?? design.sizes[0] ?? "",
  );
  const [quantity, setQuantity] = useState(1);
  const depositToday = design.depositNgn * quantity;
  const [custom, setCustom] = useState(false);
  const [m, setM] = useState({ bust: "", waist: "", hip: "", length: "" });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");

  const done = tryon?.status === "done" && tryon.resultUrl;

  // Before revealing a real result, look for a person in it (MediaPipe in the browser; waits at
  // most 4 s, and shows the result if the check can't run). Keyed by URL, set only once the
  // check answers. Mock results are the garment image by design, so they skip this.
  const [personCheck, setPersonCheck] = useState<Record<string, "passed" | "failed">>({});
  const resultUrl = done ? tryon.resultUrl! : null;
  const needsCheck = !!resultUrl && !tryon?.mock && !personCheck[resultUrl];
  useEffect(() => {
    if (!needsCheck || !resultUrl || !tryon?.tryonId) return;
    let live = true;
    const tryonId = tryon.tryonId;
    poseCheckResult(resultUrl).then(async (found) => {
      if (!live) return;
      if (found === null) return setPersonCheck((prev) => ({ ...prev, [resultUrl]: "passed" }));
      // The server combines this with its own checks and decides whether to hide the result.
      const { ok, body } = await api(`/api/tryons/${tryonId}/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personFound: found.personFound, landmarks: found.landmarks }),
      });
      if (!live) return;
      setPersonCheck((prev) => ({ ...prev, [resultUrl]: ok && body.status === "suspect" ? "failed" : "passed" }));
    });
    return () => {
      live = false;
    };
  }, [needsCheck, resultUrl, tryon?.tryonId]);
  const checking = needsCheck;
  const suspect = tryon?.status === "suspect" || (!!resultUrl && personCheck[resultUrl] === "failed");
  const ready = done && !checking && !suspect;
  // The previewed colour painted on the shopper's own result, on the phone (no credits).
  const front = useRecolour(ready ? tryon.resultUrl! : null, preview?.hex ?? null);
  const shownUrl = front.url ?? tryon?.resultUrl ?? null;
  const shownColour = front.url ? preview!.name : null;

  // Latency stage "shown": tell the server once, when the result is actually on screen.
  const shownRef = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !tryon?.tryonId || shownRef.current === tryon.tryonId) return;
    shownRef.current = tryon.tryonId;
    api(`/api/tryons/${tryon.tryonId}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shown: true }),
    });
  }, [ready, tryon?.tryonId]);
  const measurements = custom
    ? { bust: Number(m.bust), waist: Number(m.waist), hip: Number(m.hip), length: Number(m.length) }
    : undefined;

  // Size is chosen in the sheet after "I'd buy this"; the colour they'd buy is saved on its own
  // (choose), so an answer never overwrites it.
  async function react(c: Choice) {
    setChoice(c);
    if (c === "buy") setSheetOpen(true);
    await api(`/api/c/${slug}/reactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ designId: design.id, choice: c }),
    });
  }

  function choose(c: ChosenColour) {
    setChosen(c);
    setColour(c.suggested ? SUGGESTED : c.name);
    api(`/api/c/${slug}/colours`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ designId: design.id, choose: { name: c.suggested ? null : c.name, hex: c.hex } }),
    }).catch(() => null);
  }

  async function deposit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setPaying(true);
    const f = new FormData(e.currentTarget);
    const { ok, body } = await api(`/api/c/${slug}/preorders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designId: design.id,
        quantity,
        name: f.get("name"),
        phone: (f.get("phone") as string) || undefined,
        email: (f.get("email") as string) || undefined,
        // A suggested colour goes as its hex; the server records it as "not offered yet".
        ...(colour === SUGGESTED && chosen?.suggested
          ? { colourHex: chosen.hex, colourSuggested: true }
          : { colour: colour || undefined, colourHex: chosen && !chosen.suggested && chosen.name === colour ? chosen.hex : undefined }),
        size: custom ? undefined : size || undefined,
        measurements,
      }),
    });
    if (!ok) {
      setPaying(false);
      return setError(body.error ?? "Try again in a moment.");
    }
    window.location.assign(body.authorizationUrl);
  }

  return (
    <article className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        {ready ? (
          <span className="overline text-accent">Your look is ready</span>
        ) : (
          <span className="overline text-muted">{design.label}</span>
        )}
        <span className="body-sm text-muted">
          {position} of {total}
        </span>
      </div>

      {suspect ? (
        <>
          <Alert tone="error" title={SUSPECT_MESSAGE}>
            <p>Use a different photo below: just you, standing, in good light.</p>
          </Alert>
          {design.garmentUrl && (
            <div className="pw-figure pw-weave overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={design.garmentUrl} alt={`${design.title}, the designer’s photo`} className="absolute inset-0 size-full object-cover" />
            </div>
          )}
        </>
      ) : ready ? (
        <>
          <TryOnReveal
            resultUrl={shownUrl!}
            garmentUrl={design.garmentUrl}
            fabricUrl={design.fabricUrl}
            designTitle={design.title}
            mock={tryon.mock}
            colourPreview={shownColour}
          />
          <ColourPreview
            slug={slug}
            designId={design.id}
            swatches={design.swatches}
            allowSuggestions={design.allowSuggestions}
            patterned={design.patterned}
            preview={preview}
            onPreview={setPreview}
            chosen={chosen}
            onChoose={choose}
            front={front}
          />
          {/* A real back view, on designs with a back photo: one more try-on, only when asked. */}
          {design.backGarmentUrl && (
            <BackView
              slug={slug}
              designId={design.id}
              designTitle={design.title}
              backGarmentUrl={design.backGarmentUrl}
              frontUrl={shownUrl!}
              frontColour={shownColour}
              frontMock={!!tryon.mock}
              previewHex={preview?.hex ?? null}
              previewName={preview?.name ?? null}
              backTryon={backTryon}
              hasBackPhoto={hasBackPhoto}
              consent={consent}
              onStarted={onBackStarted}
              onBackPhoto={onBackPhoto}
            />
          )}
          {/* A colour preview is shared with both labels: the card builder adds them. */}
          <ShareLook
            slug={slug}
            designId={design.id}
            designTitle={design.title}
            brand={brand}
            imageUrl={shownUrl!}
            recolouredTo={shownColour}
          />
        </>
      ) : done && checking ? (
        <div className="pw-figure pw-figure--34 pw-weave flex items-center justify-center overflow-hidden rounded-lg">
          <p role="status" className="body-sm flex items-center gap-2 text-muted">
            <Loader /> Checking your preview…
          </p>
        </div>
      ) : tryon?.status === "failed" ? (
        <>
          <Alert tone="error" title="This preview didn’t work">
            <p>{tryon.error ?? "Try a different photo: one person, standing, in good light."}</p>
          </Alert>
          {design.garmentUrl && (
            <div className="pw-figure pw-weave overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={design.garmentUrl} alt={`${design.title}, the designer’s photo`} className="absolute inset-0 size-full object-cover" />
            </div>
          )}
          <TryOnButton label="Try again" busy={busy} onTryOn={onTryOn} />
        </>
      ) : !tryon ? (
        <>
          {design.garmentUrl && (
            <div className="pw-figure pw-weave overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={design.garmentUrl} alt={`${design.title}, the designer’s photo`} className="absolute inset-0 size-full object-cover" />
              <span className="pw-badge pw-badge--neutral absolute top-2 left-2">{CONCEPT_DESIGN_LABEL}</span>
            </div>
          )}
          <TryOnButton label="Try this on me" busy={busy} onTryOn={onTryOn} />
        </>
      ) : (
        <>
          {tryon?.status === "queued" && (
            <p role="status" className="body flex items-center gap-2">
              <Loader />
              {tryon.queue && tryon.queue.etaSeconds > 0
                ? `You’re in the queue: about ${tryon.queue.etaSeconds} second${tryon.queue.etaSeconds === 1 ? "" : "s"}.`
                : "You’re in the queue: starting now."}
            </p>
          )}
          <FittingRoom items={roomItems} garmentUrl={design.garmentUrl} deleteOn={deleteOn} onOpen={onOpen} />
        </>
      )}

      <div className="flex items-center justify-between gap-2">
        <button
          className="pw-btn pw-btn--secondary pw-btn--icon"
          aria-label="Previous design"
          disabled={!onPrev}
          onClick={onPrev}
        >
          <ChevronLeftIcon />
        </button>
        <h2 className="title text-center">{design.title}</h2>
        <button className="pw-btn pw-btn--secondary pw-btn--icon" aria-label="Next design" disabled={!onNext} onClick={onNext}>
          <ChevronRightIcon />
        </button>
      </div>
      <p className="body-sm text-center text-muted">
        {formatNaira(design.priceNgn)} · {formatNaira(design.depositNgn)} deposit to reserve
      </p>
      {design.description && <p className="body">{design.description}</p>}

      <div className="flex flex-col gap-2.5" role="group" aria-label="Would you buy this?">
        <span className="h4">Would you wear this?</span>
        <ReactionButton choice="buy" current={choice} onPick={react} />
        <div className="grid grid-cols-2 gap-2.5">
          <ReactionButton choice="maybe" current={choice} onPick={react} />
          <ReactionButton choice="no" current={choice} onPick={react} />
        </div>
        <p className="body-sm text-muted">
          Your answer helps {brand} decide what to make. It’s anonymous until you reserve.
        </p>
        {choice === "buy" && !sheetOpen && (
          <button className="pw-btn pw-btn--tertiary self-center" onClick={() => setSheetOpen(true)}>
            Reserve with a deposit
          </button>
        )}
      </div>

      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} label={`Reserve ${design.title}`}>
        <form onSubmit={deposit} className="flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <span className="h4">Your reservation</span>
            <span className="pw-badge pw-badge--info">Test mode</span>
          </div>
          <p className="body-sm text-muted">{SIMULATED_DEPOSIT}. Paystack runs in test mode for this demo.</p>

          <div className="flex items-center gap-3">
            {design.garmentUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={design.garmentUrl} alt="" className="aspect-[4/5] w-14 rounded-sm object-cover" />
            ) : (
              <div className="pw-weave aspect-[4/5] w-14 rounded-sm" />
            )}
            <div className="flex flex-col gap-0.5">
              <span className="title">{design.title}</span>
              <span className="body-sm text-muted">
                {[colour === SUGGESTED ? chosen?.name : colour, custom ? "Custom measurements" : size].filter(Boolean).join(" · ")} · by{" "}
                {brand}
              </span>
            </div>
          </div>

          {design.colourways.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="pw-label mb-2">
                Colour · <span className="text-muted">{colour === SUGGESTED ? chosen?.name : colour}</span>
              </legend>
              <div className="pw-chips">
                {design.colourways.map((c) => (
                  <button key={c} type="button" className="pw-chip" aria-pressed={colour === c} onClick={() => setColour(c)}>
                    {c}
                  </button>
                ))}
                {chosen?.suggested && (
                  <button type="button" className="pw-chip inline-flex! items-center gap-2!" aria-pressed={colour === SUGGESTED} onClick={() => setColour(SUGGESTED)}>
                    <span aria-hidden="true" className="inline-block size-4 shrink-0 rounded-full border border-line-strong" style={{ background: chosen.hex }} />
                    {chosen.name} (your suggestion)
                  </button>
                )}
              </div>
              {colour === SUGGESTED && (
                <p className="pw-help">
                  Not offered yet: this tells {brand} you’d buy it in this colour. It may not be made in it. The deposit terms
                  below still apply.
                </p>
              )}
            </fieldset>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className="pw-label mb-2">Size</legend>
            <div className="pw-chips">
              {design.sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="pw-chip"
                  aria-pressed={!custom && size === s}
                  onClick={() => {
                    setSize(s);
                    setCustom(false);
                  }}
                >
                  {s}
                </button>
              ))}
              {design.allowsCustom && (
                <button type="button" className="pw-chip" aria-pressed={custom} onClick={() => setCustom(true)}>
                  My measurements
                </button>
              )}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="pw-label mb-2">How many pieces?</legend>
            <div className="pw-chips">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className="pw-chip" aria-pressed={quantity === n} onClick={() => setQuantity(n)}>
                  {n}
                </button>
              ))}
            </div>
          </fieldset>

          {custom && (
            <div className="pw-card">
              <div className="pw-card__body gap-3.5! p-5!">
                <div className="flex items-center justify-between">
                  <span className="h4">My measurements</span>
                  <span className="pw-badge pw-badge--neutral">Inches</span>
                </div>
                <p className="body-sm text-muted">{MEASUREMENTS_NOTE}</p>
                <div
                  aria-hidden="true"
                  className="h-2.5 border-b border-line-strong"
                  style={{
                    background:
                      "repeating-linear-gradient(90deg,var(--line-strong) 0 1px,transparent 1px 12px) bottom/100% 6px no-repeat,repeating-linear-gradient(90deg,var(--line-strong) 0 1px,transparent 1px 60px) bottom/100% 10px no-repeat",
                  }}
                />
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ["bust", "Bust / chest"],
                      ["waist", "Waist"],
                      ["hip", "Hip"],
                      ["length", "Full length"],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="pw-field">
                      <span className="pw-label">{label}</span>
                      <div className="pw-affix pw-affix--suf">
                        <input
                          inputMode="decimal"
                          className="pw-input"
                          value={m[k]}
                          onChange={(e) => setM({ ...m, [k]: e.target.value })}
                        />
                        <span>in</span>
                      </div>
                    </label>
                  ))}
                </div>
                <p className="pw-help">Leave any you’re unsure of. {brand} confirms on WhatsApp before cutting.</p>
              </div>
            </div>
          )}

          <span aria-hidden="true" className="pw-stitch pw-stitch--line" />
          <div className="flex flex-col gap-2">
            <div className="body flex justify-between">
              <span className="text-muted">Full price{quantity > 1 ? ` (${quantity} × ${formatNaira(design.priceNgn)})` : ""}</span>
              <span>{formatNaira(design.priceNgn * quantity)}</span>
            </div>
            <div className="h4 flex justify-between">
              <span>Deposit today ({depositPct}%)</span>
              <span>{formatNaira(depositToday)}</span>
            </div>
            <div className="body-sm flex justify-between">
              <span className="text-muted">Balance when it’s made</span>
              <span>{formatNaira((design.priceNgn - design.depositNgn) * quantity)}</span>
            </div>
          </div>

          <label className="pw-field">
            <span className="pw-label">Your name</span>
            <input name="name" className="pw-input" required autoComplete="name" />
          </label>
          <label className="pw-field">
            <span className="pw-label">Phone</span>
            <input name="phone" className="pw-input" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" />
            <p className="pw-help">For WhatsApp updates about your order.</p>
          </label>
          <label className="pw-field">
            <span className="pw-label">Email (optional)</span>
            <input name="email" type="email" className="pw-input" autoComplete="email" />
          </label>

          <Alert tone="info" title="Fully refundable">
            <p>
              If this design isn’t produced, your {formatNaira(depositToday)} goes back to the card or account you
              paid with. {PREVIEW_NOTE}
            </p>
            <p>{REAL_USE_DEPOSIT}</p>
          </Alert>
          {error && (
            <Alert tone="error" title="Payment didn’t start">
              <p>Nothing was charged. {error}</p>
            </Alert>
          )}
          <button className="pw-btn pw-btn--primary pw-btn--block" disabled={paying} aria-busy={paying}>
            {paying && <Loader />}
            Pay {formatNaira(depositToday)} deposit
          </button>
          <p className="caption flex items-center justify-center gap-1.5 text-muted">
            <LockIcon className="size-4" /> Secured by Paystack. PreWear never sees your card details.
          </p>
          <button type="button" className="pw-btn pw-btn--tertiary self-center" onClick={() => setSheetOpen(false)}>
            Not now
          </button>
        </form>
      </BottomSheet>
    </article>
  );
}
