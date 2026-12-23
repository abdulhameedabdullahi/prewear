import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/pw/logo";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-4 py-12">
      <Link href="/" aria-label="PreWear home" className="self-start">
        <Wordmark height={40} />
      </Link>
      <div className="flex flex-col gap-2">
        <h1 className="h2">Sign in to PreWear</h1>
        <p className="body text-muted">We&apos;ll email you a sign-in link. No password needed.</p>
      </div>
      <Suspense>
        <SignInForm />
      </Suspense>
    </main>
  );
}
