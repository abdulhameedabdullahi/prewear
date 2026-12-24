import { z } from "zod";
import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { clientIp, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Judge mode: the right code (env JUDGE_CODE) lifts the per-shopper try-on caps for this
 * shopper session only. The per-IP, campaign and credit limits still apply. Every use is in the
 * audit log and on the admin page.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/judge">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  // Few guesses: the code is the only thing between a visitor and extra credits.
  rateLimit(`judge-ip:${clientIp(req)}`, 5, 10 * 60_000);
  const { code } = await parseJson(req, z.object({ code: z.string().min(1).max(128) }));
  const expected = env().JUDGE_CODE;
  if (!expected || !safeEqual(code, expected)) throw new HttpError(403, "That judge code isn’t right.", "BAD_JUDGE_CODE");

  const { error } = await adminClient()
    .from("shoppers")
    .update({ judge_at: new Date().toISOString() } as never)
    .eq("id", shopperId)
    .is("judge_at", null);
  if (error) throw error;
  await audit(`shopper:${shopperId}`, "judge.enabled", "shopper", shopperId, { campaignId: campaign.id });
  return json({ ok: true });
});
