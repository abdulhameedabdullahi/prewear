import "server-only";
import { HttpError } from "@/lib/http";
import type { createClient } from "@/lib/supabase/server";
import { currentVerdict } from "@/lib/report-data";
import type { VerdictKind } from "@/lib/verdict";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The designer's own design (RLS) with its campaign, or a 404. */
export async function ownDesign(supabase: Supabase, id: string) {
  const { data } = await supabase
    .from("designs")
    .select("*, campaigns!inner(id, title, brand_name, slug, status, closes_at, deposit_pct, photo_retention_days, tryon_cap, is_demo)")
    .eq("id", id)
    .maybeSingle();
  if (!data) throw new HttpError(404, "Design not found", "NOT_FOUND");
  return data as Record<string, unknown> & {
    id: string;
    title: string;
    status: "active" | "producing" | "cancelled";
    campaign_id: string;
    campaigns: {
      id: string;
      title: string;
      brand_name: string;
      slug: string;
      status: "draft" | "live" | "closed";
      closes_at: string;
      deposit_pct: number;
      photo_retention_days: number;
      tryon_cap: number;
      is_demo: boolean;
    };
  };
}

/** What the audit log records with each action: the verdict at the time, and whether it was overridden. */
export async function decisionMeta(campaignId: string, designId: string, action: VerdictKind) {
  const verdict = await currentVerdict(campaignId, designId);
  return { verdict: verdict?.kind ?? null, reason: verdict?.reason ?? null, override: verdict?.kind !== action };
}
