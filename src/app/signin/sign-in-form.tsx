"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { Alert, Loader } from "@/components/pw/brand";
import { MailIcon } from "@/components/pw/icons";

export function SignInForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">(
    params.get("error") ? "error" : "idle",
  );
  const [message, setMessage] = useState(params.get("error") ? "That link has expired. Request a new one." : "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const next = params.get("next") ?? "/dashboard";
    const { error } = await createClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setState("error");
      setMessage(error.message);
    } else {
      setState("sent");
    }
  }

  if (state === "sent") {
    return (
      <Alert tone="success" title="Check your email">
        <p>
          We sent a sign-in link to <strong>{email}</strong>. Open it on this device.
        </p>
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="pw-field">
        <span className="pw-label">Email</span>
        <input
          className="pw-input"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@yourlabel.ng"
        />
      </label>
      <button className="pw-btn pw-btn--primary pw-btn--block" disabled={state === "sending"} aria-busy={state === "sending"}>
        {state === "sending" ? <Loader /> : <MailIcon />}
        Email me a link
      </button>
      {state === "error" && (
        <Alert tone="error" title="We couldn’t sign you in">
          <p>{message}</p>
        </Alert>
      )}
    </form>
  );
}
