"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function PublishButton({ campaignId, disabled }: { campaignId: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function publish() {
    setBusy(true);
    const res = await fetch(`/api/campaigns/${campaignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "publish" }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error ?? "Could not publish");
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button className="btn-primary" onClick={publish} disabled={busy || disabled}>
        {busy ? "Publishing…" : "Publish and share"}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
