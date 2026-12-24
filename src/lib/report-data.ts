import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Campaign, Design } from "@/lib/campaigns";
import { tryonEffect, type AfterChoice, type BeforeChoice, type DesignStats, type Report } from "@/lib/report";
import { verdictFor } from "@/lib/verdict";

const top = (values: (string | null)[]) => {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** Deposits are the main signal; reactions are secondary (PRD: Risks). */
const scoreOf = (s: Pick<DesignStats, "deposits" | "buy" | "maybe">) => s.deposits * 10 + s.buy * 2 + s.maybe * 0.5;

export async function buildReport(campaignId: string): Promise<Report> {
  const db = adminClient();
  const [{ data: campaign }, { data: designs }, { count: linkOpens }, { count: shoppers }] = await Promise.all([
    db.from("campaigns").select("*").eq("id", campaignId).single<Campaign>(),
    db.from("designs").select("*").eq("campaign_id", campaignId).order("position"),
    db.from("link_opens").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId),
    db.from("shoppers").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId),
  ]);
  const list = (designs ?? []) as Design[];
  const ids = list.map((d) => d.id);

  const [{ data: tryons }, { data: reactions }, { data: preorders }] = await Promise.all([
    db.from("tryons").select("design_id, photos!inner(shopper_id)").in("design_id", ids).eq("status", "done"),
    db.from("reactions").select("design_id, choice, before_choice").in("design_id", ids),
    db.from("preorders").select("design_id, amount_ngn, colour, size, measurements").in("design_id", ids).eq("status", "paid"),
  ]);

  type T = { design_id: string; photos: { shopper_id: string } };
  type R = { design_id: string; choice: AfterChoice | null; before_choice: BeforeChoice | null };
  type P = { design_id: string; amount_ngn: number; colour: string | null; size: string | null; measurements: unknown };
  const timing = { status: campaign!.status, closesAt: campaign!.closes_at };
  // Demo only: judge as on closing day (see Report.verdictsAsOf). Real campaigns: now.
  const asOf = campaign!.is_demo && campaign!.status !== "closed" ? new Date(campaign!.closes_at) : null;

  const stats: DesignStats[] = list.map((d) => {
    const rs = ((reactions ?? []) as R[]).filter((r) => r.design_id === d.id);
    const ps = ((preorders ?? []) as P[]).filter((p) => p.design_id === d.id);
    // Shoppers, not try-ons: replacing a photo makes a second try-on of the same design.
    const triedOn = new Set(((tryons ?? []) as unknown as T[]).filter((t) => t.design_id === d.id).map((t) => t.photos.shopper_id));
    const s = {
      id: d.id,
      title: d.title,
      status: d.status,
      priceNgn: d.price_ngn,
      threshold: d.threshold,
      tryons: triedOn.size,
      buy: rs.filter((r) => r.choice === "buy").length,
      maybe: rs.filter((r) => r.choice === "maybe").length,
      no: rs.filter((r) => r.choice === "no").length,
      deposits: ps.length,
      committedNgn: ps.reduce((sum, p) => sum + p.amount_ngn, 0),
      topSize: top(ps.map((p) => p.size)),
      topColour: top(ps.map((p) => p.colour)),
      customCount: ps.filter((p) => p.measurements).length,
      score: 0,
      effect: tryonEffect(rs.map((r) => ({ before: r.before_choice, after: r.choice }))),
    };
    return { ...s, score: scoreOf(s), verdict: verdictFor(s, timing, asOf ?? new Date()) };
  });

  stats.sort((a, b) => b.score - a.score);
  return {
    linkOpens: linkOpens ?? 0,
    shoppers: shoppers ?? 0,
    designs: stats,
    recommendation: recommend(stats),
    sample: campaign!.is_demo,
    verdictsAsOf: asOf?.toISOString() ?? null,
    campaign: { title: campaign!.title, brand: campaign!.brand_name, status: campaign!.status, closesAt: campaign!.closes_at },
  };
}

/** F16: one plain sentence, e.g. "Make Ankara wrap dress first: 14 deposits, mostly M in emerald." */
export function recommend(ranked: DesignStats[]): string {
  const active = ranked.filter((d) => d.status !== "cancelled");
  const best = active[0];
  if (!best || best.score === 0) return "Not enough signal yet. Share the link again on WhatsApp to get more try-ons.";

  const detail: string[] = [];
  if (best.deposits > 0) {
    const mostly = [best.topSize, best.topColour && `in ${best.topColour}`].filter(Boolean).join(" ");
    detail.push(`${best.deposits} deposit${best.deposits === 1 ? "" : "s"}${mostly ? `, mostly ${mostly}` : ""}`);
  } else {
    detail.push(`${best.buy} "I'd buy this" but no deposits yet`);
  }
  const verdict = best.deposits >= best.threshold ? "Make" : "Lead with";
  let sentence = `${verdict} ${best.title} first: ${detail.join("")}.`;
  if (best.deposits < best.threshold) sentence += ` It needs ${best.threshold - best.deposits} more to reach your threshold.`;
  return sentence;
}

/**
 * The verdict a design has right now, for the audit log of a Make / Change / Drop action, so the
 * log shows whether the designer followed the verdict or overrode it.
 */
export async function currentVerdict(campaignId: string, designId: string) {
  const report = await buildReport(campaignId);
  const d = report.designs.find((x) => x.id === designId);
  return d ? { kind: d.verdict.kind, reason: d.verdict.reason } : null;
}
