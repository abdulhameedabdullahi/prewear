"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function AddDesignForm({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    const res = await fetch(`/api/campaigns/${campaignId}/designs`, { method: "POST", body: new FormData(form) });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error ?? "Could not add the design");
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="card flex flex-col gap-3">
      <h3 className="font-semibold">Add a design</h3>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Garment image (flat lay, mannequin or sketch)</span>
        <input name="garment" type="file" accept="image/jpeg,image/png" required className="field" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Product title (sent to Clothsy to improve results)</span>
        <input name="title" className="field" required maxLength={120} placeholder="Ankara wrap dress, puff sleeves" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Description</span>
        <textarea name="description" className="field" rows={2} maxLength={600} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Price (₦)</span>
          <input name="priceNgn" type="number" min={500} className="field" required placeholder="45000" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Produce at (deposits)</span>
          <input name="threshold" type="number" min={1} defaultValue={10} className="field" required />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Colourways (comma separated)</span>
        <input name="colourways" className="field" placeholder="Emerald, Mustard, Indigo adire" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Sizes (comma separated)</span>
        <input name="sizes" className="field" defaultValue="S, M, L, XL, XXL" />
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input name="allowsCustom" type="checkbox" className="size-5" />
        <span>Accept custom measurements (made to measure)</span>
      </label>
      <button className="btn-primary" disabled={busy}>
        {busy ? "Uploading…" : "Add design"}
      </button>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
