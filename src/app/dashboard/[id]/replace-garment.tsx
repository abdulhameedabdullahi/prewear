"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorText, Loader } from "@/components/pw/brand";

/** Clothsy refused a garment photo (GARMENT_REJECTED): upload a clearer one to turn try-ons back on. */
export function ReplaceGarment({ designId }: { designId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("garment", file);
    form.set("replaceGarmentOnly", "1");
    const res = await fetch(`/api/designs/${designId}`, { method: "PATCH", body: form });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? "The photo wasn’t replaced. Try again.");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className={`pw-btn pw-btn--secondary self-start ${busy ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
        {busy && <Loader />}
        {busy ? "Uploading…" : "Replace garment photo"}
        <input type="file" accept="image/jpeg,image/png" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
