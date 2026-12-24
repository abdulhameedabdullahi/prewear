import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { buildReport } from "@/lib/report-data";

/** F15 + F16: dashboard counts and the recommendation. Polled by the dashboard. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/campaigns/[id]/report">) => {
  const { id } = await ctx.params;
  const { supabase } = await designerFromRequest();
  // RLS: this only finds the campaign if the designer owns it.
  const { data } = await supabase.from("campaigns").select("id").eq("id", id).maybeSingle();
  if (!data) throw new HttpError(404, "Campaign not found", "NOT_FOUND");
  return json(await buildReport(id), { headers: { "Cache-Control": "no-store" } });
});
