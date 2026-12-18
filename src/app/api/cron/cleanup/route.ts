import { handle, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { deleteShopperPhotos } from "@/lib/photo-deletion";

/**
 * Vercel Cron (daily): auto-close campaigns past their closing date, then delete customer
 * photos and try-on results photo_retention_days after close. Garment images are kept.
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
    .select("id, closed_at, photo_retention_days")
    .eq("status", "closed")
    .eq("is_demo", false)
    .not("closed_at", "is", null);

  let deleted = 0;
  for (const c of (campaigns ?? []) as { id: string; closed_at: string; photo_retention_days: number }[]) {
    const due = new Date(c.closed_at);
    due.setDate(due.getDate() + c.photo_retention_days);
    if (due > now) continue;

    const { data: shoppers } = await db.from("shoppers").select("id").eq("campaign_id", c.id);
    const count = await deleteShopperPhotos({ shopperIds: ((shoppers ?? []) as { id: string }[]).map((s) => s.id) });
    if (count) await audit("cron", "photo.deleted", "campaign", c.id, { count, by: "retention" });
    deleted += count;
  }

  return json({ closedCampaigns: closed?.length ?? 0, photosDeleted: deleted });
});
