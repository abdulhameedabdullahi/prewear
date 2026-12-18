"use client";

import { useState } from "react";

export function DeletePhotoButton({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");

  async function remove() {
    setState("busy");
    const res = await fetch(`/api/c/${slug}/photo`, { method: "DELETE" });
    setState(res.ok ? "done" : "error");
  }

  if (state === "done") {
    return (
      <p role="status" className="text-sm text-muted">
        Your photo and previews have been deleted. Your pre-order is not affected.
      </p>
    );
  }
  return (
    <button className="btn-ghost text-danger" onClick={remove} disabled={state === "busy"}>
      {state === "error" ? "Try again: delete my photo" : "Delete my photo and previews now"}
    </button>
  );
}
