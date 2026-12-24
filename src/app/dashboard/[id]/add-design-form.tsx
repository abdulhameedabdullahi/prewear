"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Loader } from "@/components/pw/brand";
import { ImageIcon } from "@/components/pw/icons";
import { AUDIENCES, AUDIENCE_LABEL, type Audience } from "@/lib/audience";
import { detailsFor } from "@/lib/colourways";
import { PALETTE, paletteColour } from "@/lib/palette";

const withCommas = (digits: string) => (digits ? Number(digits).toLocaleString("en-NG") : "");

/** The fields an existing design starts from, when the form edits it instead of adding one. */
export type EditableDesign = {
  id: string;
  title: string;
  description: string | null;
  price_ngn: number;
  audience?: Audience;
  colourways: string[];
  colour_details?: unknown;
  patterned?: boolean;
  allow_suggestions?: boolean;
  sizes: string[];
  sample_size?: string | null;
  allows_custom: boolean;
  min_order_pieces: number;
  break_even_pieces: number;
  money_needed_ngn: number | null;
  fabric_image_path?: string | null;
  back_image_path?: string | null;
};

export function AddDesignForm({
  campaignId,
  primary,
  design,
}: {
  campaignId: string;
  primary?: boolean;
  /** Edit this design (draft campaigns only) instead of adding a new one. */
  design?: EditableDesign;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [price, setPrice] = useState(design ? withCommas(String(design.price_ngn)) : "");
  const [moneyNeeded, setMoneyNeeded] = useState(design?.money_needed_ngn != null ? withCommas(String(design.money_needed_ngn)) : "");
  const editing = Boolean(design);
  const [fileName, setFileName] = useState("");
  const [fabricName, setFabricName] = useState("");
  const [backName, setBackName] = useState("");
  // Colours offered: palette colours ticked, plus the designer's own named colours. The one in the
  // garment photo ("sample") goes first: the try-on shows it, and verdicts compare against it.
  const [ticked, setTicked] = useState<string[]>(() => (design?.colourways ?? []).flatMap((c) => paletteColour(c)?.name ?? []));
  const [customText, setCustomText] = useState(() => (design?.colourways ?? []).filter((c) => !paletteColour(c)).join(", "));
  const [sample, setSample] = useState(design?.colourways[0] ?? "");
  const custom = customText
    .split(",")
    .map((c) => c.trim())
    .filter((c, i, all) => c && !paletteColour(c) && all.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i);
  const chosen = [...PALETTE.map((c) => c.name).filter((n) => ticked.includes(n)), ...custom];
  const sampleName = chosen.find((c) => c.toLowerCase() === sample.toLowerCase()) ?? chosen[0] ?? "";
  const colourNames = sampleName ? [sampleName, ...chosen.filter((c) => c !== sampleName)] : [];
  const saved = design ? detailsFor(design.colourways, design.colour_details) : [];
  const [colourFiles, setColourFiles] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    data.set("priceNgn", price.replace(/\D/g, ""));
    data.set("moneyNeededNgn", moneyNeeded.replace(/\D/g, ""));
    setBusy(true);
    setError("");
    setWarnings([]);
    const res = editing
      ? await fetch(`/api/designs/${design!.id}`, { method: "PATCH", body: data })
      : await fetch(`/api/campaigns/${campaignId}/designs`, { method: "POST", body: data });
    setBusy(false);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error ?? "Check the fields and try again.");
    setWarnings(body.warnings ?? []);
    if (!editing) {
      form.reset();
      setPrice("");
      setMoneyNeeded("");
      setTicked([]);
      setCustomText("");
      setSample("");
    }
    setFileName("");
    setFabricName("");
    setBackName("");
    setColourFiles({});
    router.refresh();
  }

  return (
    <form onSubmit={submit} className={editing ? "flex flex-col" : "pw-card max-w-2xl"}>
      <div className={editing ? "flex flex-col gap-5" : "pw-card__body gap-5! p-6!"}>
        {!editing && <h3 className="h4">Add a design</h3>}

        <label className="pw-upload cursor-pointer gap-2! focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <span className="text-accent">
            <ImageIcon />
          </span>
          <span className="h4">{fileName || (editing ? "New garment image (optional)" : "Garment image")}</span>
          <span className="body-sm text-muted">
            Flat lay, mannequin or model on a plain ground, the garment filling most of the frame. JPG or PNG.
          </span>
          <span className="pw-btn pw-btn--secondary">{fileName ? "Choose another" : "Choose image"}</span>
          <input
            name="garment"
            type="file"
            accept="image/jpeg,image/png"
            required={!editing}
            className="sr-only"
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
          />
        </label>

        <div className="pw-field">
          <span className="pw-label">Back of the garment (optional)</span>
          <p className="pw-help">
            The same garment from behind, framed like the front: flat lay, mannequin or model on a plain ground, the garment
            filling most of the frame. JPG or PNG. With it, shoppers can ask for a real AI try-on of the back (it uses one
            of their try-ons). Without it, the back view doesn’t appear for this design.
          </p>
          <label className="pw-btn pw-btn--secondary cursor-pointer self-start focus-within:outline-2 focus-within:outline-focus">
            {backName || (design?.back_image_path ? "Replace back photo" : "Choose back photo")}
            <input
              name="back"
              type="file"
              accept="image/jpeg,image/png"
              className="sr-only"
              onChange={(e) => setBackName(e.target.files?.[0]?.name ?? "")}
            />
          </label>
          {editing && design?.back_image_path && !backName && (
            <label className="pw-check">
              <input name="removeBack" type="checkbox" value="1" />
              <span>Remove the back photo</span>
            </label>
          )}
        </div>

        <div className="pw-field">
          <span className="pw-label">Real fabric close-up (optional)</span>
          <p className="pw-help">
            A photo of the actual cloth, up close. Shoppers see it beside every try-on as “Real fabric”, because the AI
            preview shows the style, not the exact fabric.
          </p>
          <label className="pw-btn pw-btn--secondary cursor-pointer self-start focus-within:outline-2 focus-within:outline-focus">
            {fabricName || (design?.fabric_image_path ? "Replace fabric photo" : "Choose fabric photo")}
            <input
              name="fabric"
              type="file"
              accept="image/jpeg,image/png"
              className="sr-only"
              onChange={(e) => setFabricName(e.target.files?.[0]?.name ?? "")}
            />
          </label>
          {editing && design?.fabric_image_path && !fabricName && (
            <label className="pw-check">
              <input name="removeFabric" type="checkbox" value="1" />
              <span>Remove the fabric photo</span>
            </label>
          )}
        </div>

        <label className="pw-field">
          <span className="pw-label">Design name</span>
          <input
            name="title"
            className="pw-input"
            required
            maxLength={120}
            placeholder="Ìràwọ̀ wrap dress, puff sleeves"
            defaultValue={design?.title}
          />
          <p className="pw-help">Describe the garment plainly. It also helps the try-on.</p>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="pw-label mb-1">Who is it for?</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {AUDIENCES.map((a) => (
              <label key={a} className="pw-check">
                <input type="radio" name="audience" value={a} required defaultChecked={design?.audience === a} />
                <span>{AUDIENCE_LABEL[a]}</span>
              </label>
            ))}
          </div>
          <p className="pw-help">
            Shoppers can filter to their own, so nobody spends a try-on on a design not meant for them. It also helps the
            try-on place the garment.
          </p>
        </fieldset>
        <label className="pw-field">
          <span className="pw-label">Description</span>
          <textarea
            name="description"
            className="pw-input h-auto! py-3"
            rows={2}
            maxLength={600}
            defaultValue={design?.description ?? undefined}
          />
        </label>
        <label className="pw-field">
          <span className="pw-label">Price</span>
          <div className="pw-affix pw-affix--pre">
            <span>₦</span>
            <input
              className="pw-input"
              inputMode="numeric"
              required
              placeholder="45,000"
              value={price}
              onChange={(e) => setPrice(withCommas(e.target.value.replace(/\D/g, "").slice(0, 8)))}
            />
          </div>
        </label>
        <fieldset className="flex flex-col gap-3">
          <legend className="pw-label mb-1">When can you make it?</legend>
          <p className="pw-help -mt-1">We recommend making it once reservations reach the larger of these two numbers.</p>
          <div className="grid grid-cols-2 gap-4">
            <label className="pw-field">
              <span className="pw-label">Minimum order</span>
              <div className="pw-affix pw-affix--suf">
                <input
                  name="minOrderPieces"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  defaultValue={design?.min_order_pieces ?? 10}
                  className="pw-input pr-16!"
                  required
                />
                <span>pieces</span>
              </div>
              <p className="pw-help">The smallest run your tailor or manufacturer will make.</p>
            </label>
            <label className="pw-field">
              <span className="pw-label">Break-even</span>
              <div className="pw-affix pw-affix--suf">
                <input
                  name="breakEvenPieces"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  defaultValue={design?.break_even_pieces ?? 10}
                  className="pw-input pr-16!"
                  required
                />
                <span>pieces</span>
              </div>
              <p className="pw-help">How many you must sell to cover your costs.</p>
            </label>
          </div>
          <label className="pw-field">
            <span className="pw-label">Money needed before production (optional)</span>
            <div className="pw-affix pw-affix--pre">
              <span>₦</span>
              <input
                className="pw-input"
                inputMode="numeric"
                placeholder="429,000"
                value={moneyNeeded}
                onChange={(e) => setMoneyNeeded(withCommas(e.target.value.replace(/\D/g, "").slice(0, 10)))}
              />
            </div>
            <p className="pw-help">Fabric, tailoring and other costs you pay up front. Used only to show your cash gap.</p>
          </label>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="pw-label mb-1">Colours it’s offered in</legend>
          <p className="pw-help -mt-1">
            Tick the colours you can make it in. No photo needed: shoppers see each one on their own try-on (an approximate
            preview made on their phone).
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PALETTE.map((c) => {
              const on = ticked.includes(c.name);
              return (
                <label key={c.name} className="pw-check min-h-11 rounded-md border border-line px-3 py-2 has-[:checked]:border-ink">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => setTicked((prev) => (on ? prev.filter((n) => n !== c.name) : [...prev, c.name]))}
                  />
                  <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-line-strong" style={{ background: c.hex }} />
                  <span>{c.name}</span>
                </label>
              );
            })}
          </div>
          <label className="pw-field">
            <span className="pw-label">Other colours (optional)</span>
            <input
              className="pw-input"
              placeholder="Indigo adire, Champagne"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
            />
            <p className="pw-help">Your own colour names, separated by commas. Pick a shade for each below.</p>
          </label>
          {/* What the server reads: every colour offered, the one in the photo first. */}
          <input type="hidden" name="colourways" value={colourNames.join(", ")} />
        </fieldset>
        {colourNames.length > 0 && (
          <fieldset className="flex flex-col gap-3">
            <legend className="pw-label mb-1">Each colour</legend>
            <p className="pw-help -mt-1">
              Choose the one in your garment photo. A real photo of the cloth in a colour is optional: shoppers see it beside the
              preview as “Real fabric in this colour”.
            </p>
            <ul className="flex flex-col gap-2">
              {colourNames.map((name, i) => {
                const before = saved.find((c) => c.name.toLowerCase() === name.toLowerCase());
                const palette = paletteColour(name);
                return (
                  <li key={name} className="flex flex-wrap items-center gap-3">
                    {palette ? (
                      <>
                        <span aria-hidden="true" className="size-10 rounded-sm border border-line" style={{ background: palette.hex }} />
                        <input type="hidden" name={`colourHex_${i}`} value={palette.hex} />
                      </>
                    ) : (
                      <input
                        type="color"
                        name={`colourHex_${i}`}
                        defaultValue={before?.hex ?? "#888888"}
                        aria-label={`Shade of ${name}`}
                        className="h-10 w-12 cursor-pointer rounded-sm border border-line bg-raised"
                      />
                    )}
                    <span className="body min-w-24">{name}</span>
                    <label className="pw-check">
                      <input type="radio" name="sampleColourChoice" checked={name === sampleName} onChange={() => setSample(name)} />
                      <span>In my photo</span>
                    </label>
                    <label className="pw-btn pw-btn--secondary cursor-pointer focus-within:outline-2 focus-within:outline-focus">
                      {colourFiles[name] || (before?.photo_path ? "Replace photo" : "Real photo (optional)")}
                      <input
                        name={`colourPhoto_${i}`}
                        type="file"
                        accept="image/jpeg,image/png"
                        className="sr-only"
                        aria-label={`Real photo of the fabric in ${name} (optional)`}
                        onChange={(e) => setColourFiles((prev) => ({ ...prev, [name]: e.target.files?.[0]?.name ?? "" }))}
                      />
                    </label>
                    {before?.photo_path && (
                      <label className="pw-check">
                        <input name={`removeColourPhoto_${i}`} type="checkbox" value="1" />
                        <span>Remove photo</span>
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
            <label className="pw-check">
              <input name="patterned" type="checkbox" defaultChecked={design?.patterned} />
              <span>Patterned fabric (a multi-colour print)</span>
            </label>
            <p className="pw-help -mt-1">
              Shoppers are then told the colour preview is only a rough guide for a print, and to check the real fabric photo.
            </p>
          </fieldset>
        )}
        <label className="pw-check">
          <input type="hidden" name="allowSuggestions" value="off" />
          <input name="allowSuggestions" type="checkbox" value="on" defaultChecked={design?.allow_suggestions ?? true} />
          <span>Let customers suggest other colours</span>
        </label>
        <p className="pw-help -mt-3">
          Shoppers can pick any colour to preview, and mark it as the one they’d buy. You’ll see which ones come up most.
        </p>
        <label className="pw-field">
          <span className="pw-label">Sizes</span>
          <input name="sizes" className="pw-input" defaultValue={design ? design.sizes.join(", ") : "S, M, L, XL, XXL"} />
          <p className="pw-help">Separate with commas, e.g. S, M, L, XL or 8, 10, 12, 14, 16. Shoppers pick their usual size from this list.</p>
        </label>
        <label className="pw-field">
          <span className="pw-label">Sample size (optional)</span>
          <input name="sampleSize" className="pw-input" maxLength={20} placeholder="10" defaultValue={design?.sample_size ?? undefined} />
          <p className="pw-help">
            The size your physical sample was made in. One of your sizes above. We’ll tell you when reservations sit far from
            it.
          </p>
        </label>
        <label className="pw-check">
          <input name="allowsCustom" type="checkbox" defaultChecked={design?.allows_custom} />
          <span>Accept custom measurements (made to measure)</span>
        </label>
        {warnings.length > 0 && (
          <Alert tone="warning" title={editing ? "Design saved, with a tip" : "Design added, with a tip"}>
            {warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </Alert>
        )}
        {error && (
          <Alert tone="error" title={editing ? "The design wasn’t saved" : "The design wasn’t added"}>
            <p>{error}</p>
          </Alert>
        )}
        <button
          className={`pw-btn ${primary ? "pw-btn--primary" : "pw-btn--secondary"} self-start`}
          disabled={busy}
          aria-busy={busy}
        >
          {busy && <Loader />}
          {busy ? (editing ? "Saving…" : "Uploading…") : editing ? "Save changes" : "Add design"}
        </button>
      </div>
    </form>
  );
}
