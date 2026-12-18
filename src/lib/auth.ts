import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { HttpError } from "@/lib/http";
import { env } from "@/lib/env";

/** For pages: the signed-in designer, or redirect to /signin. */
export async function requireDesigner() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/signin");
  return { supabase, user: data.user };
}

/** For route handlers: the signed-in designer, or a 401. */
export async function designerFromRequest() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new HttpError(401, "Sign in first", "UNAUTHENTICATED");
  return { supabase, user: data.user };
}

export function isAdmin(email: string | undefined) {
  if (!email) return false;
  return env()
    .ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .includes(email.toLowerCase());
}
