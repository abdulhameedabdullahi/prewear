import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { consentBody } from "@/lib/validation/schemas";
import { CONSENT_TEXT_VERSION } from "@/lib/consent";
import { currentShopperId, startShopperSession } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { clientIp, saltedHash } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";

/** F6: record consent (timestamp, text version, hashed IP) and start the anonymous session. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/consent">) => {
  const { slug } = await ctx.params;
  const ip = clientIp(req);
  rateLimit(`consent:${ip}`, 20, 60_000);
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const body = await parseJson(req, consentBody);
  if (body.consentTextVersion !== CONSENT_TEXT_VERSION) {
    throw new HttpError(409, "The consent text was updated. Please reload and read it again.", "STALE_CONSENT");
  }

  const shopperId = (await currentShopperId(campaign.id)) ?? (await startShopperSession(campaign.id));
  const { error } = await adminClient()
    .from("consents")
    .insert({
      shopper_id: shopperId,
      consent_text_version: CONSENT_TEXT_VERSION,
      age_confirmed: true,
      ip_hash: saltedHash(ip),
    } as never);
  if (error) throw error;
  await audit(`shopper:${shopperId}`, "consent.given", "shopper", shopperId, { version: CONSENT_TEXT_VERSION });
  return json({ ok: true }, { status: 201 });
});
