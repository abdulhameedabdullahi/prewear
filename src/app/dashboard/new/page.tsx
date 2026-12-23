"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Loader } from "@/components/pw/brand";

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
    if (!res.ok) return setError(body.error ?? "Check the fields and try again.");
    router.push(`/dashboard/${body.id}`);
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-md flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="overline text-muted">New campaign</span>
        <h1 className="h2">Start a collection.</h1>
      </div>
      <label className="pw-field">
        <span className="pw-label">Campaign name</span>
        <input name="title" className="pw-input" required placeholder="December Ankara drop" />
        <p className="pw-help">Customers see this on the link preview.</p>
      </label>
      <label className="pw-field">
        <span className="pw-label">Brand name</span>
        <input name="brandName" className="pw-input" required placeholder="Adaeze Studio" />
      </label>
      <label className="pw-field">
        <span className="pw-label">Closing date</span>
        <input name="closesAt" type="date" className="pw-input" required />
      </label>
      <label className="pw-field">
        <span className="pw-label">Deposit</span>
        <div className="pw-affix pw-affix--suf">
          <input name="depositPct" type="number" inputMode="numeric" min={5} max={100} defaultValue={20} className="pw-input" required />
          <span>%</span>
        </div>
        <p className="pw-help">Share of the price a customer pays to reserve. Fully refundable.</p>
      </label>
      <label className="pw-field">
        <span className="pw-label">Try-on limit for this campaign</span>
        <input name="tryonCap" type="number" inputMode="numeric" min={0} max={95} defaultValue={30} className="pw-input" required />
        <p className="pw-help">Each finished try-on uses one Clothsy credit.</p>
      </label>
      {error && (
        <Alert tone="error" title="The campaign wasn’t created">
          <p>{error}</p>
        </Alert>
      )}
      <button className="pw-btn pw-btn--primary pw-btn--block" disabled={busy} aria-busy={busy}>
        {busy && <Loader />}
        Create and add designs
      </button>
    </form>
  );
}
