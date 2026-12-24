import { campaignBySlug } from "@/lib/campaigns";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { requireShopper } from "@/lib/shopper-session";
import { adminClient } from "@/lib/supabase/admin";
import { preorderBody } from "@/lib/validation/schemas";
import { depositFor } from "@/lib/format";
import { initializeTransaction } from "@/lib/paystack";
import { env } from "@/lib/env";
import { randomToken } from "@/lib/crypto";

type DesignRow = { id: string; title: string; price_ngn: number; status: string; allows_custom: boolean };

/** F13: create a pending pre-order and hand back the hosted Paystack checkout URL. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/c/[slug]/preorders">) => {
  const { slug } = await ctx.params;
  const campaign = await campaignBySlug(slug, { requireLive: true });
  const shopperId = await requireShopper(campaign.id);
  const body = await parseJson(req, preorderBody);
  const db = adminClient();

  const { data: design } = await db
    .from("designs")
    .select("id, title, price_ngn, status, allows_custom")
    .eq("id", body.designId)
    .eq("campaign_id", campaign.id)
    .maybeSingle<DesignRow>();
  if (!design || design.status === "cancelled") throw new HttpError(404, "Design not available", "NOT_FOUND");
  if (body.measurements && !design.allows_custom) {
    throw new HttpError(422, "This design is not made to measure", "NO_CUSTOM");
  }

  // Name and contact are collected only here, for refunds and updates.
  await db
    .from("shoppers")
    .update({ name: body.name, phone: body.phone ?? null, email: body.email ?? null } as never)
    .eq("id", shopperId);

  // The deposit is per piece; commitments are counted in pieces.
  const amount = depositFor(design.price_ngn, campaign.deposit_pct) * body.quantity;
  const reference = `pw_${randomToken(12).replace(/[^A-Za-z0-9]/g, "")}`;
  const { data: preorder, error } = await db
    .from("preorders")
    .insert({
      shopper_id: shopperId,
      design_id: design.id,
      amount_ngn: amount,
      quantity: body.quantity,
      colour: body.colour ?? null,
      size: body.size ?? null,
      measurements: body.measurements ?? null,
      paystack_reference: reference,
    } as never)
    .select("id")
    .single<{ id: string }>();
  if (error) throw error;

  const appUrl = env().NEXT_PUBLIC_APP_URL;
  const tx = await initializeTransaction({
    // Paystack requires an email; phone-only customers get a non-deliverable placeholder.
    email: body.email ?? `shopper-${shopperId.slice(0, 8)}@prewear.invalid`,
    amountNgn: amount,
    reference,
    callbackUrl: `${appUrl}/c/${slug}/receipt?ref=${reference}`,
    metadata: { preorder_id: preorder.id, campaign_id: campaign.id, design_id: design.id },
  });
  return json({ authorizationUrl: tx.authorization_url, reference, amountNgn: amount }, { status: 201 });
});
