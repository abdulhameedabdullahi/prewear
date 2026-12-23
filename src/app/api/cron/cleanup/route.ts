import { handle, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { deleteShopperPhotos } from "@/lib/photo-deletion";
import { DEMO_MODEL_RELEASE } from "@/lib/consent";

/**
 * Vercel Cron (daily): auto-close campaigns past their closing date, then delete customer
 * photos and try-on results photo_retention_days after close, demo campaigns included (their
 * seeded sample models excepted). Garment images are kept.
 */
export const GET = handle(async (req: Request) => {
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env().CRON_SECRET}`)) return json({ error: "unauthorised" }, { status: 401 });

  const db = adminClient();
  const now = new Date();

  const { data: closed } = await db
    .from("campaigns")
    .update({ status: "closed", closed_at: now.toISOString() } as never)
    .eq("status", "live")
    .lt("closes_at", now.toISOString())
    .select("id");

  const { data: campaigns } = await db
    .from("campaigns")
    .select("id, closes_at, closed_at, photo_retention_days, is_demo")
    .eq("status", "closed")
    .not("closed_at", "is", null);

  let deleted = 0;
  for (const c of (campaigns ?? []) as {
    id: string;
    closes_at: string;
    closed_at: string;
    photo_retention_days: number;
    is_demo: boolean;
  }[]) {
    // The consent screen promises closes_at + retention (lib/consent deletionDate). This job only
    // notices the close at its next run, so count from whichever came first: never late.
    const due = new Date(Math.min(new Date(c.closes_at).getTime(), new Date(c.closed_at).getTime()));
    due.setDate(due.getDate() + c.photo_retention_days);
    if (due > now) continue;

    const { data: shoppers } = await db.from("shoppers").select("id").eq("campaign_id", c.id);
    let shopperIds = ((shoppers ?? []) as { id: string }[]).map((s) => s.id);
    if (c.is_demo) {
      // Demo visitors were promised the same deletion date as everyone else. Only the seeded
      // sample models, who signed model releases, keep their photos.
      const { data: models } = await db
        .from("consents")
        .select("shopper_id, shoppers!inner(campaign_id)")
        .eq("shoppers.campaign_id", c.id)
        .eq("consent_text_version", DEMO_MODEL_RELEASE);
      const keep = new Set(((models ?? []) as { shopper_id: string }[]).map((m) => m.shopper_id));
      shopperIds = shopperIds.filter((id) => !keep.has(id));
    }
    const count = await deleteShopperPhotos({ shopperIds });
    if (count) await audit("cron", "photo.deleted", "campaign", c.id, { count, by: "retention" });
    deleted += count;
  }

  return json({ closedCampaigns: closed?.length ?? 0, photosDeleted: deleted });
});
