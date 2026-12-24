import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError } from "@/lib/http";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Quote everything and neutralise spreadsheet formula injection.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

type Row = {
  amount_ngn: number;
  quantity: number;
  colour: string | null;
  size: string | null;
  measurements: Record<string, number> | null;
  paid_at: string;
  designs: { title: string };
  shoppers: { name: string | null; phone: string | null; email: string | null };
};

/** F17: production sheet. Only paid pre-orders on designs that are not cancelled. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/campaigns/[id]/export.csv">) => {
  const { id } = await ctx.params;
  const { supabase } = await designerFromRequest();
  const { data: campaign } = await supabase.from("campaigns").select("id, slug").eq("id", id).maybeSingle();
  if (!campaign) throw new HttpError(404, "Campaign not found", "NOT_FOUND");

  const { data, error } = await supabase
    .from("preorders")
    .select(
      "amount_ngn, quantity, colour, size, measurements, paid_at, designs!inner(title, campaign_id, status), shoppers!inner(name, phone, email)",
    )
    .eq("designs.campaign_id", id)
    .neq("designs.status", "cancelled")
    .eq("status", "paid")
    .order("paid_at");
  if (error) throw error;

  const header = [
    "Design",
    "Pieces",
    "Colour",
    "Size",
    "Bust (in)",
    "Waist (in)",
    "Hip (in)",
    "Length (in)",
    "Customer",
    "Phone",
    "Email",
    "Deposit (NGN)",
    "Paid at",
  ];
  const lines = ((data ?? []) as unknown as Row[]).map((r) =>
    [
      r.designs.title,
      r.quantity,
      r.colour,
      r.measurements ? "Custom" : r.size,
      r.measurements?.bust,
      r.measurements?.waist,
      r.measurements?.hip,
      r.measurements?.length,
      r.shoppers.name,
      r.shoppers.phone,
      r.shoppers.email,
      r.amount_ngn,
      r.paid_at,
    ]
      .map(cell)
      .join(","),
  );

  return new Response([header.map(cell).join(","), ...lines].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${campaign.slug}-production.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
