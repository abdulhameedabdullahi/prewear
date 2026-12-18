import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

let admin: ReturnType<typeof createClient> | undefined;

/**
 * Service-role client. Bypasses RLS, so only use it in route handlers after
 * the caller has been authorised (shopper session, designer ownership, webhook signature).
 */
export function adminClient() {
  if (!admin) {
    const e = env();
    admin = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

export const BUCKETS = {
  garments: "garments",
  photos: "shopper-photos",
  results: "tryon-results",
} as const;

/** Signed URLs expire after 10 minutes (PRD: Data protection). */
export const SIGNED_URL_TTL = 600;

export async function signedUrl(bucket: string, path: string, ttl = SIGNED_URL_TTL) {
  const { data, error } = await adminClient().storage.from(bucket).createSignedUrl(path, ttl);
  if (error) throw error;
  return data.signedUrl;
}
