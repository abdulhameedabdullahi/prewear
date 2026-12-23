"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorText, Loader } from "@/components/pw/brand";

export function PublishButton({ campaignId, disabled }: { campaignId: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function publish() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/campaigns/${campaignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "publish" }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error ?? "Try again in a moment.");
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button className="pw-btn pw-btn--primary" onClick={publish} disabled={busy || disabled} aria-busy={busy}>
        {busy && <Loader />}
        Publish and share
      </button>
      {disabled && <p className="pw-help">Add at least one design to publish.</p>}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
