import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Campaign, Design } from "@/lib/campaigns";
import { outsideSampleNote, pieceMatrix, sizeCurve } from "@/lib/sizes";
import { sizeGroupEffects, tryonEffect, type AfterChoice, type BeforeChoice, type DesignStats, type Report } from "@/lib/report";
import { MIN_TRYONS_FOR_STATS, colourAdvice, targetOf, verdictFor } from "@/lib/verdict";
import { wantedColours } from "@/lib/palette";
import { detailsFor } from "@/lib/colourways";

const top = (values: (string | null)[]) => {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** Deposits are the main signal; reactions are secondary (PRD: Risks). */
const scoreOf = (s: Pick<DesignStats, "pieces" | "buy" | "maybe">) => s.pieces * 10 + s.buy * 2 + s.maybe * 0.5;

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

  const [{ data: tryons }, { data: reactions }, { data: preorders }, { data: views }, { data: shares }, { data: sized }] = await Promise.all([
    db.from("tryons").select("design_id, photos!inner(shopper_id)").in("design_id", ids).eq("status", "done"),
    db.from("reactions").select("shopper_id, design_id, choice, before_choice, colour, colour_hex, colour_suggested").in("design_id", ids),
    // "paid" excludes refunded deposits, which move to "refunded".
    db
      .from("preorders")
      .select("shopper_id, design_id, amount_ngn, quantity, colour, size, measurements")
      .in("design_id", ids)
      .eq("status", "paid"),
    db.from("design_views").select("design_id, shopper_id").in("design_id", ids),
    db.from("design_shares").select("design_id, kind").in("design_id", ids),
    // The size each shopper said they usually wear (asked, never guessed from a photo).
    db.from("shoppers").select("id, usual_size").eq("campaign_id", campaignId).not("usual_size", "is", null),
  ]);

  type T = { design_id: string; photos: { shopper_id: string } };
  type R = {
    shopper_id: string;
    design_id: string;
    choice: AfterChoice | null;
    before_choice: BeforeChoice | null;
    colour: string | null;
    colour_hex: string | null;
    colour_suggested: boolean;
  };
  type P = {
    shopper_id: string;
    design_id: string;
    amount_ngn: number;
    quantity: number;
    colour: string | null;
    size: string | null;
    measurements: unknown;
  };
  const usualSize = new Map(((sized ?? []) as { id: string; usual_size: string }[]).map((x) => [x.id, x.usual_size]));
  // One row per shopper, design and kind: counts of shoppers, never who.
  const shareRows = (shares ?? []) as { design_id: string; kind: "shared" | "saved" }[];
  const timing = { status: campaign!.status, closesAt: campaign!.closes_at, startedAt: campaign!.published_at };

  const stats: DesignStats[] = list.map((d) => {
    const rs = ((reactions ?? []) as R[]).filter((r) => r.design_id === d.id);
    const ps = ((preorders ?? []) as P[]).filter((p) => p.design_id === d.id);
    // Shoppers, not try-ons: replacing a photo makes a second try-on of the same design.
    // Only try-ons that passed our checks (status done; suspect ones are hidden from shoppers).
    const triedOn = new Set(((tryons ?? []) as unknown as T[]).filter((t) => t.design_id === d.id).map((t) => t.photos.shopper_id));
    const depositorIds = new Set(ps.map((p) => p.shopper_id));
    // "This is the colour I'd buy", from shoppers who said "I'd buy this" or "Maybe": offered
    // colourways and suggested colours (grouped by the nearest named colour).
    const interested = rs.filter((r) => r.choice === "buy" || r.choice === "maybe");
    const wanted = wantedColours(
      interested
        .filter((r) => r.colour || r.colour_hex)
        .map((r) => ({ name: r.colour, hex: r.colour_hex, suggested: r.colour_suggested })),
      detailsFor(d.colourways, d.colour_details).map((c) => ({ name: c.name, hex: c.hex })),
    );
    const advice = colourAdvice(wanted, interested.length, d.colourways[0] ?? null);
    const s = {
      id: d.id,
      title: d.title,
      status: d.status,
      tryonBlocked: Boolean(d.tryon_blocked_reason),
      // Anyone who tried it on also saw it, even if the view wasn't recorded.
      saw: new Set([
        ...((views ?? []) as { design_id: string; shopper_id: string }[]).filter((v) => v.design_id === d.id).map((v) => v.shopper_id),
        ...triedOn,
      ]).size,
      shared: shareRows.filter((x) => x.design_id === d.id && x.kind === "shared").length,
      saved: shareRows.filter((x) => x.design_id === d.id && x.kind === "saved").length,
      priceNgn: d.price_ngn,
      minOrder: d.min_order_pieces,
      breakEven: d.break_even_pieces,
      target: targetOf({ minOrder: d.min_order_pieces, breakEven: d.break_even_pieces }),
      moneyNeededNgn: d.money_needed_ngn,
      tryons: triedOn.size,
      statsEnough: triedOn.size >= MIN_TRYONS_FOR_STATS,
      buy: rs.filter((r) => r.choice === "buy").length,
      maybe: rs.filter((r) => r.choice === "maybe").length,
      no: rs.filter((r) => r.choice === "no").length,
      pieces: ps.reduce((sum, p) => sum + p.quantity, 0),
      depositors: new Set(ps.map((p) => p.shopper_id)).size,
      committedNgn: ps.reduce((sum, p) => sum + p.amount_ngn, 0),
      topSize: top(ps.map((p) => p.size)),
      topColour: top(ps.map((p) => p.colour)),
      wantedColours: wanted,
      // Against the sampled colour (the first colourway, the one in the garment photo).
      colourNote: advice.change,
      produceNote: advice.produce,
      customCount: ps.filter((p) => p.measurements).length,
      score: 0,
      effect: tryonEffect(
        rs.map((r) => ({
          before: r.before_choice,
          after: r.choice,
          passedTryon: triedOn.has(r.shopper_id),
          deposited: depositorIds.has(r.shopper_id),
        })),
      ),
    };
    const curve = sizeCurve({
      sizes: d.sizes,
      sampleSize: d.sample_size,
      buyerSizes: rs.filter((r) => r.choice === "buy").map((r) => usualSize.get(r.shopper_id) ?? null),
      deposits: ps.filter((p) => !p.measurements).map((p) => ({ size: p.size, quantity: p.quantity })),
    });
    const sizes = {
      sampleSize: d.sample_size,
      sizeCurve: curve,
      sizeNote: outsideSampleNote(curve),
      pieceMatrix: pieceMatrix(
        ps.map((p) => ({ size: p.size, colour: p.colour, quantity: p.quantity, custom: Boolean(p.measurements) })),
        d.sizes,
        d.colourways,
      ),
      sizeGroups: sizeGroupEffects(
        rs.map((r) => ({
          before: r.before_choice,
          after: r.choice,
          passedTryon: triedOn.has(r.shopper_id),
          deposited: depositorIds.has(r.shopper_id),
          size: usualSize.get(r.shopper_id) ?? null,
        })),
      ),
    };
    return { ...s, ...sizes, score: scoreOf(s), verdict: verdictFor(s, timing) };
  });

  stats.sort((a, b) => b.score - a.score);
  return {
    linkOpens: linkOpens ?? 0,
    shoppers: shoppers ?? 0,
    designs: stats,
    recommendation: recommend(stats),
    sample: campaign!.is_demo,
    campaign: { title: campaign!.title, brand: campaign!.brand_name, status: campaign!.status, closesAt: campaign!.closes_at },
  };
}

/** F16: one plain sentence, used when nothing has a signal yet. */
export function recommend(ranked: DesignStats[]): string {
  const best = ranked.filter((d) => d.status !== "cancelled")[0];
  if (!best || best.score === 0) return "Not enough signal yet. Share the link again on WhatsApp to get more try-ons.";
  const mostly = [best.topSize, best.topColour && `in ${best.topColour}`].filter(Boolean).join(" ");
  return `${best.title} leads with ${best.pieces} piece${best.pieces === 1 ? "" : "s"} reserved${mostly ? `, mostly ${mostly}` : ""}, of a target of ${best.target}.`;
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
