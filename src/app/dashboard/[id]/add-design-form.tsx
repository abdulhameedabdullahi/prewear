"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Loader } from "@/components/pw/brand";
import { ImageIcon } from "@/components/pw/icons";

const withCommas = (digits: string) => (digits ? Number(digits).toLocaleString("en-NG") : "");

/** The fields an existing design starts from, when the form edits it instead of adding one. */
export type EditableDesign = {
  id: string;
  title: string;
  description: string | null;
  price_ngn: number;
  colourways: string[];
  sizes: string[];
  allows_custom: boolean;
  threshold: number;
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
  const editing = Boolean(design);
  const [fileName, setFileName] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    data.set("priceNgn", price.replace(/\D/g, ""));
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
    }
    setFileName("");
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
        <div className="grid grid-cols-2 gap-4">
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
          <label className="pw-field">
            <span className="pw-label">Make at</span>
            <div className="pw-affix pw-affix--suf">
              <input name="threshold" type="number" inputMode="numeric" min={1} defaultValue={design?.threshold ?? 10} className="pw-input pr-24!" required />
              <span>deposits</span>
            </div>
          </label>
        </div>
        <label className="pw-field">
          <span className="pw-label">Colourways</span>
          <input
            name="colourways"
            className="pw-input"
            placeholder="Emerald, Mustard, Indigo adire"
            defaultValue={design?.colourways.join(", ")}
          />
          <p className="pw-help">Separate with commas.</p>
        </label>
        <label className="pw-field">
          <span className="pw-label">Sizes</span>
          <input name="sizes" className="pw-input" defaultValue={design ? design.sizes.join(", ") : "S, M, L, XL, XXL"} />
          <p className="pw-help">Separate with commas, e.g. S–XXL or UK 8–20.</p>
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
