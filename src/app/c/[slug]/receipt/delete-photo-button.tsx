"use client";

import { useState } from "react";
import { Alert, Loader } from "@/components/pw/brand";
import { TrashIcon } from "@/components/pw/icons";

export function DeletePhotoButton({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");

  async function remove() {
    setState("busy");
    const res = await fetch(`/api/c/${slug}/photo`, { method: "DELETE" });
    setState(res.ok ? "done" : "error");
  }

  if (state === "done") {
    return (
      <Alert tone="success" title="Photo deleted">
        <p>Your photo and previews are gone. Your reservation is not affected.</p>
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <button
        className="pw-btn pw-btn--destructive pw-btn--block"
        onClick={remove}
        disabled={state === "busy"}
        aria-busy={state === "busy"}
      >
        {state === "busy" ? <Loader /> : <TrashIcon />}
        Delete my photo and previews
      </button>
      {state === "error" && (
        <Alert tone="error" title="Your photo wasn’t deleted">
          <p>Nothing was removed. Check your connection and try again.</p>
        </Alert>
      )}
    </div>
  );
}
