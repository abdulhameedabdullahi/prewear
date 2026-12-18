import "server-only";
import { cookies } from "next/headers";
import { adminClient } from "@/lib/supabase/admin";
import { randomToken, saltedHash } from "@/lib/crypto";
import { HttpError } from "@/lib/http";

// Anonymous shopper session: random token in an HTTP-only cookie, only its hash in the DB.
const cookieName = (campaignId: string) => `pw_${campaignId.slice(0, 8)}`;

export async function startShopperSession(campaignId: string) {
  const token = randomToken();
  const { data, error } = await adminClient()
    .from("shoppers")
    .insert({ campaign_id: campaignId, session_token_hash: saltedHash(token) } as never)
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;
  (await cookies()).set(cookieName(campaignId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 45,
  });
  return data.id;
}

export async function currentShopperId(campaignId: string): Promise<string | null> {
  const token = (await cookies()).get(cookieName(campaignId))?.value;
  if (!token) return null;
  const { data } = await adminClient()
    .from("shoppers")
    .select("id")
    .eq("campaign_id", campaignId)
    .eq("session_token_hash", saltedHash(token))
    .maybeSingle<{ id: string }>();
  return data?.id ?? null;
}

export async function requireShopper(campaignId: string) {
  const id = await currentShopperId(campaignId);
  if (!id) throw new HttpError(401, "Please accept the consent screen first", "NO_SESSION");
  return id;
}
