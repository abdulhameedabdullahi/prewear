"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function NewCampaignPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const res = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: f.get("title"),
        brandName: f.get("brandName"),
        closesAt: f.get("closesAt"),
        depositPct: Number(f.get("depositPct")),
        tryonCap: Number(f.get("tryonCap")),
      }),
    });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Could not create the campaign");
    router.push(`/dashboard/${body.id}`);
  }

  const [inTwoWeeks] = useState(() => new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10));

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-2xl font-semibold">New campaign</h1>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Campaign name</span>
        <input name="title" className="field" required placeholder="December Ankara drop" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Brand name</span>
        <input name="brandName" className="field" required placeholder="Adaeze Studio" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Closing date</span>
        <input name="closesAt" type="date" className="field" required defaultValue={inTwoWeeks} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Deposit (% of price)</span>
        <input name="depositPct" type="number" min={5} max={100} defaultValue={20} className="field" required />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Try-on limit for this campaign</span>
        <input name="tryonCap" type="number" min={0} max={95} defaultValue={30} className="field" required />
        <span className="text-xs text-muted">Each finished try-on uses one Clothsy credit.</span>
      </label>
      <button className="btn-primary" disabled={busy}>
        {busy ? "Creating…" : "Create and add designs"}
      </button>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
