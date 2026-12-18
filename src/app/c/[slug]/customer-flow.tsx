"use client";

import { useEffect, useRef, useState } from "react";
import { formatNaira } from "@/lib/format";
import { PhotoError, preparePhoto } from "@/lib/client/resize";

export type PublicDesign = {
  id: string;
  label: string;
  title: string;
  description: string | null;
  priceNgn: number;
  depositNgn: number;
  colourways: string[];
  sizes: string[];
  allowsCustom: boolean;
  garmentUrl: string | null;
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

type Step = "intro" | "consent" | "photo" | "gallery";
type TryOnState = { tryonId: string | null; status: "pending" | "done" | "failed"; resultUrl?: string | null; error?: string | null };

const api = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
};

export function CustomerFlow(props: Props) {
  const [step, setStep] = useState<Step>("intro");
  const [tryons, setTryons] = useState<Record<string, TryOnState>>({});

  // Resume after reload: skip consent/photo if this browser already did them.
  useEffect(() => {
    api(`/api/c/${props.slug}/me`).then(({ body }) => {
      if (body.hasPhoto) startTryons();
      else if (body.consented) setStep("photo");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.slug]);

  async function startTryons() {
    setStep("gallery");
    const { ok, body } = await api(`/api/c/${props.slug}/tryons`, { method: "POST" });
    if (!ok) {
      setTryons(Object.fromEntries(props.designs.map((d) => [d.id, { tryonId: null, status: "failed", error: body.error }])));
      return;
    }
    setTryons(
      Object.fromEntries(
        (body.tryons as { designId: string; tryonId: string | null; status: TryOnState["status"]; error?: string }[]).map((t) => [
          t.designId,
          { tryonId: t.tryonId, status: t.status, error: t.error },
        ]),
      ),
    );
  }

  if (props.status === "closed") {
    return (
      <div className="card">
        <h1 className="text-xl font-semibold">{props.title}</h1>
        <p className="mt-2 text-muted">This campaign has closed. Thank you for your interest in {props.brand}.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header>
        <p className="text-sm font-semibold text-accent">{props.brand}</p>
        <h1 className="text-2xl font-semibold">{props.title}</h1>
      </header>

      {step === "intro" && <Intro {...props} onStart={() => setStep("consent")} />}
      {step === "consent" && <Consent {...props} onDone={() => setStep("photo")} />}
      {step === "photo" && <PhotoStep {...props} onDone={startTryons} />}
      {step === "gallery" && <Gallery {...props} tryons={tryons} setTryons={setTryons} />}
    </div>
  );
}

function Intro({ designs, depositPct, onStart }: Props & { onStart: () => void }) {
  return (
    <>
      <p className="text-muted">
        These designs aren&apos;t made yet. See each one on yourself, tell us what you&apos;d buy, and reserve with a
        refundable {depositPct}% deposit.
      </p>
      <ul className="grid grid-cols-2 gap-3">
        {designs.map((d) => (
          <li key={d.id} className="card flex flex-col gap-2 p-2">
            {d.garmentUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.garmentUrl} alt={d.title} className="aspect-[3/4] w-full rounded-xl object-cover" />
            )}
            <p className="text-sm font-medium">{d.title}</p>
            <p className="text-sm text-muted">{formatNaira(d.priceNgn)}</p>
          </li>
        ))}
      </ul>
      <button className="btn-primary sticky bottom-4" onClick={onStart}>
        See them on you
      </button>
    </>
  );
}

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
    if (!ok) return setError(body.error ?? "Could not save your consent");
    onDone();
  }

  return (
    <section className="card flex flex-col gap-4" aria-labelledby="consent-title">
      <h2 id="consent-title" className="text-lg font-semibold">
        Before you upload a photo
      </h2>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
        {consent.points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span>I am 18 or older</span>
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="size-5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>I agree to my photo being used this way</span>
      </label>
      <button className="btn-primary" disabled={!adult || !agree || busy} onClick={submit}>
        Continue
      </button>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function PhotoStep({ slug, samples, onDone }: Props & { onDone: () => void }) {
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setProblems([]);
    setBusy(true);
    try {
      const { blob, brightness, width, height } = await preparePhoto(file);
      const local: string[] = [];
      if (brightness < 45) local.push("The photo is too dark. Stand facing a window or a bright light.");
      if (height < width) local.push("Hold your phone upright so your whole body fits in the frame.");
      if (local.length) return setProblems(local);

      const form = new FormData();
      form.set("photo", blob, "photo.jpg");
      const { ok, body } = await api(`/api/c/${slug}/photo`, { method: "POST", body: form });
      if (!ok) return setProblems(body.problems ?? [body.error ?? "Upload failed. Try again."]);
      onDone();
    } catch (e) {
      setProblems([e instanceof PhotoError ? e.message : "Could not read that photo. Try another one."]);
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
    if (!ok) return setProblems([body.error ?? "Could not use that sample"]);
    onDone();
  }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) upload(f);
    e.target.value = "";
  };

  return (
    <section className="card flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Add one photo of yourself</h2>
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>Just you in the photo, standing</li>
        <li>Full body or from the knees up</li>
        <li>Good light, plain background if you can</li>
      </ul>
      <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="user" hidden onChange={onFile} />
      <input ref={galleryRef} type="file" accept="image/jpeg,image/png" hidden onChange={onFile} />
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-primary" disabled={busy} onClick={() => cameraRef.current?.click()}>
          Take photo
        </button>
        <button className="btn-ghost" disabled={busy} onClick={() => galleryRef.current?.click()}>
          From gallery
        </button>
      </div>
      {busy && (
        <p role="status" className="text-sm text-muted">
          Checking your photo…
        </p>
      )}
      {problems.length > 0 && (
        <ul role="alert" className="flex flex-col gap-1 text-sm text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {samples.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-sm font-medium">Or try the demo with a sample model (no credits used)</p>
          <div className="grid grid-cols-3 gap-2">
            {samples.map((s) => (
              <button key={s.id} disabled={busy} onClick={() => pickSample(s.id)} className="flex flex-col gap-1 text-left text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={`Sample model ${s.name}`} className="aspect-[3/4] w-full rounded-lg object-cover" />
                {s.name}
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
}: Props & { tryons: Record<string, TryOnState>; setTryons: React.Dispatch<React.SetStateAction<Record<string, TryOnState>>> }) {
  const [index, setIndex] = useState(0);
  const design = designs[index];

  // Poll every 3 s while any try-on is pending. Each finishes independently.
  useEffect(() => {
    const pending = Object.entries(tryons).filter(([, t]) => t.status === "pending" && t.tryonId);
    if (!pending.length) return;
    const timer = setTimeout(async () => {
      const updates = await Promise.all(
        pending.map(async ([designId, t]) => {
          const { ok, body } = await api(`/api/tryons/${t.tryonId}`);
          return [designId, ok ? { ...t, status: body.status, resultUrl: body.resultUrl, error: body.error } : t] as const;
        }),
      );
      setTryons((prev) => ({ ...prev, ...Object.fromEntries(updates) }));
    }, 3000);
    return () => clearTimeout(timer);
  }, [tryons, setTryons]);

  const done = Object.values(tryons).filter((t) => t.status === "done").length;

  return (
    <section className="flex flex-col gap-4">
      <p className="text-sm text-muted" role="status" aria-live="polite">
        {done < designs.length ? `Dressing you… ${done} of ${designs.length} ready` : "All designs ready"}
      </p>
      <nav className="flex gap-2 overflow-x-auto" aria-label="Designs">
        {designs.map((d, i) => (
          <button
            key={d.id}
            onClick={() => setIndex(i)}
            className={`btn shrink-0 border text-sm ${i === index ? "border-accent bg-accent/10" : "border-line"}`}
            aria-current={i === index}
          >
            {d.label} {tryons[d.id]?.status === "done" ? "✓" : ""}
          </button>
        ))}
      </nav>
      {design && (
        <DesignCard key={design.id} slug={slug} design={design} tryon={tryons[design.id]} />
      )}
      <div className="flex justify-between">
        <button className="btn-ghost" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          ← Previous
        </button>
        <button className="btn-ghost" disabled={index === designs.length - 1} onClick={() => setIndex(index + 1)}>
          Next →
        </button>
      </div>
      {designerWhatsapp && (
        <a className="text-center text-sm text-accent underline" href={`https://wa.me/${designerWhatsapp.replace(/\D/g, "")}`}>
          Questions? WhatsApp {brand}
        </a>
      )}
    </section>
  );
}

function DesignCard({ slug, design, tryon }: { slug: string; design: PublicDesign; tryon?: TryOnState }) {
  const [choice, setChoice] = useState<"buy" | "maybe" | "no" | null>(null);
  const [colour, setColour] = useState(design.colourways[0] ?? "");
  const [size, setSize] = useState(design.sizes[0] ?? "");
  const [custom, setCustom] = useState(false);
  const [m, setM] = useState({ bust: "", waist: "", hip: "", length: "" });
  const [showDeposit, setShowDeposit] = useState(false);
  const [error, setError] = useState("");

  const measurements = custom
    ? { bust: Number(m.bust), waist: Number(m.waist), hip: Number(m.hip), length: Number(m.length) }
    : undefined;

  async function react(c: "buy" | "maybe" | "no") {
    setChoice(c);
    await api(`/api/c/${slug}/reactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ designId: design.id, choice: c, colour: colour || undefined, size: custom ? undefined : size || undefined, measurements }),
    });
    if (c === "buy") setShowDeposit(true);
  }

  async function deposit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const { ok, body } = await api(`/api/c/${slug}/preorders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designId: design.id,
        name: f.get("name"),
        phone: (f.get("phone") as string) || undefined,
        email: (f.get("email") as string) || undefined,
        colour: colour || undefined,
        size: custom ? undefined : size || undefined,
        measurements,
      }),
    });
    if (!ok) return setError(body.error ?? "Could not start the deposit");
    window.location.assign(body.authorizationUrl);
  }

  return (
    <article className="card flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2">
        <figure className="flex flex-col gap-1">
          {design.garmentUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={design.garmentUrl} alt={`${design.title} on its own`} className="aspect-[3/4] w-full rounded-xl object-cover" />
          )}
          <figcaption className="text-xs text-muted">The design</figcaption>
        </figure>
        <figure className="flex flex-col gap-1">
          {tryon?.status === "done" && tryon.resultUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tryon.resultUrl} alt={`AI-generated preview of you wearing ${design.title}`} className="aspect-[3/4] w-full rounded-xl object-cover" />
          ) : (
            <div className="flex aspect-[3/4] w-full items-center justify-center rounded-xl bg-background p-3 text-center text-sm text-muted">
              {tryon?.status === "failed" ? (tryon.error ?? "This one didn't work. Try a different photo.") : "Dressing you… almost there"}
            </div>
          )}
          <figcaption className="text-xs text-muted">On you · AI-generated preview</figcaption>
        </figure>
      </div>

      <div>
        <h2 className="text-lg font-semibold">{design.title}</h2>
        <p className="text-muted">
          {formatNaira(design.priceNgn)} · deposit {formatNaira(design.depositNgn)}
        </p>
        {design.description && <p className="mt-1 text-sm">{design.description}</p>}
      </div>

      {design.colourways.length > 0 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-sm font-medium">Colour</legend>
          {design.colourways.map((c) => (
            <button key={c} type="button" onClick={() => setColour(c)} className={`btn border text-sm ${colour === c ? "border-accent bg-accent/10" : "border-line"}`}>
              {c}
            </button>
          ))}
        </fieldset>
      )}

      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-1 text-sm font-medium">Size</legend>
        {design.sizes.map((s) => (
          <button key={s} type="button" onClick={() => { setSize(s); setCustom(false); }} className={`btn border text-sm ${!custom && size === s ? "border-accent bg-accent/10" : "border-line"}`}>
            {s}
          </button>
        ))}
        {design.allowsCustom && (
          <button type="button" onClick={() => setCustom(true)} className={`btn border text-sm ${custom ? "border-accent bg-accent/10" : "border-line"}`}>
            Custom
          </button>
        )}
      </fieldset>

      {custom && (
        <div className="grid grid-cols-2 gap-2">
          {(["bust", "waist", "hip", "length"] as const).map((k) => (
            <label key={k} className="flex flex-col gap-1 text-sm capitalize">
              {k} (in)
              <input inputMode="decimal" className="field" value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} />
            </label>
          ))}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Would you buy this?">
        {([["buy", "I'd buy this"], ["maybe", "Maybe"], ["no", "Not for me"]] as const).map(([c, label]) => (
          <button key={c} onClick={() => react(c)} className={`btn border text-sm ${choice === c ? "border-accent bg-accent text-accent-contrast" : "border-line"}`} aria-pressed={choice === c}>
            {label}
          </button>
        ))}
      </div>

      {showDeposit && (
        <form onSubmit={deposit} className="flex flex-col gap-3 border-t border-line pt-4">
          <p className="text-sm">
            Reserve it with a refundable deposit of <strong>{formatNaira(design.depositNgn)}</strong>. If {""}
            the design isn&apos;t made, you get it back in full. The preview shows the style, not the exact fit or fabric.
          </p>
          <input name="name" className="field" placeholder="Your name" required autoComplete="name" />
          <input name="phone" className="field" placeholder="Phone (for WhatsApp updates)" inputMode="tel" autoComplete="tel" />
          <input name="email" type="email" className="field" placeholder="Email (optional)" autoComplete="email" />
          <button className="btn-primary">Pay {formatNaira(design.depositNgn)} deposit</button>
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </form>
      )}
    </article>
  );
}
