import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { HttpError } from "@/lib/http";

export type Campaign = {
  id: string;
  designer_id: string;
  slug: string;
  title: string;
  brand_name: string;
  status: "draft" | "live" | "closed";
  closes_at: string;
  deposit_pct: number;
  photo_retention_days: number;
  tryon_cap: number;
  is_demo: boolean;
  published_at: string | null;
};

export type Design = {
  id: string;
  campaign_id: string;
  position: number;
  title: string;
  description: string | null;
  price_ngn: number;
  /** Who it is for: shoppers can filter to their own audience. */
  audience: "women" | "men" | "unisex";
  garment_image_path: string | null;
  colourways: string[];
  /** Per colourway name: hex for the colour preview and an optional real photo (lib/colourways.ts). */
  colour_details: unknown;
  /** A multi-colour print: the colour preview says it is only a rough guide. */
  patterned: boolean;
  /** Shoppers may suggest colours the design isn't offered in. */
  allow_suggestions: boolean;
  sizes: string[];
  /** The size the physical sample was made in (one of sizes), for the size curve. */
  sample_size: string | null;
  allows_custom: boolean;
  /** Smallest run the tailor or manufacturer will make. */
  min_order_pieces: number;
  /** Pieces to sell to cover costs. target = max(min order, break-even). */
  break_even_pieces: number;
  /** Optional: money needed before production can start; used only for the cash gap. */
  money_needed_ngn: number | null;
  status: "active" | "producing" | "cancelled";
  /** Set on the v2 copy a CHANGE creates: the original design, and the verdict reason to pin. */
  revised_from: string | null;
  revision_note: string | null;
  /** GARMENT_REJECTED: Clothsy refused the photo; no try-ons until it's replaced. */
  tryon_blocked_reason: string | null;
  /** Optional close-up of the real fabric, shown beside each try-on. */
  fabric_image_path: string | null;
  /** Optional photo of the back of the garment: shoppers can then see a real back view. */
  back_image_path: string | null;
};

/** Public lookup by slug for customer routes. Only live (or closed, read-only) campaigns. */
export async function campaignBySlug(slug: string, opts: { requireLive?: boolean } = {}) {
  const { data } = await adminClient()
    .from("campaigns")
    .select("*")
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle<Campaign>();
  if (!data) throw new HttpError(404, "Campaign not found", "NOT_FOUND");
  if (opts.requireLive && data.status !== "live") throw new HttpError(409, "This campaign has closed", "CLOSED");
  return data;
}

export async function designsFor(campaignId: string) {
  const { data, error } = await adminClient()
    .from("designs")
    .select("*")
    .eq("campaign_id", campaignId)
    .neq("status", "cancelled")
    .order("position");
  if (error) throw error;
  return (data ?? []) as Design[];
}
