import { designerFromRequest } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { ownDesign } from "@/lib/design-actions";

export type Depositor = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  amountNgn: number;
  quantity: number;
  colour: string | null;
  size: string | null;
  custom: boolean;
  status: "paid" | "refunded";
  refundRequestedAt: string | null;
  refundError: string | null;
};

/** Depositors on one design, for MAKE (WhatsApp each one) and DROP (refund status per deposit). */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/designs/[id]/deposits">) => {
  const { id } = await ctx.params;
  const { supabase } = await designerFromRequest();
  const design = await ownDesign(supabase, id);
  // RLS: designers read pre-orders on their own designs and those shoppers' contact details.
  const { data, error } = await supabase
    .from("preorders")
    .select("id, amount_ngn, quantity, colour, size, measurements, status, refund_requested_at, refund_error, paid_at, shoppers(name, phone, email)")
    .eq("design_id", id)
    .in("status", ["paid", "refunded"])
    .order("paid_at");
  if (error) throw error;

  type Row = {
    id: string;
    amount_ngn: number;
    quantity: number;
    colour: string | null;
    size: string | null;
    measurements: unknown;
    status: "paid" | "refunded";
    refund_requested_at: string | null;
    refund_error: string | null;
    shoppers: { name: string | null; phone: string | null; email: string | null } | null;
  };
  const depositors: Depositor[] = ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    name: r.shoppers?.name ?? null,
    phone: r.shoppers?.phone ?? null,
    email: r.shoppers?.email ?? null,
    amountNgn: r.amount_ngn,
    quantity: r.quantity,
    colour: r.colour,
    size: r.size,
    custom: Boolean(r.measurements),
    status: r.status,
    refundRequestedAt: r.refund_requested_at,
    refundError: r.refund_error,
  }));
  return json(
    { design: { title: design.title, status: design.status }, brand: design.campaigns.brand_name, depositors },
    { headers: { "Cache-Control": "no-store" } },
  );
});
