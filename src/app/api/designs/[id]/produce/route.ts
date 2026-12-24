import { designerFromRequest } from "@/lib/auth";
import { handle, HttpError, json } from "@/lib/http";
import { audit } from "@/lib/audit";
import { decisionMeta, ownDesign } from "@/lib/design-actions";

/** MAKE: mark the design "In production". Messaging depositors is left to the designer. */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/designs/[id]/produce">) => {
  const { id } = await ctx.params;
  const { supabase, user } = await designerFromRequest();
  const design = await ownDesign(supabase, id);
  if (design.status === "cancelled") throw new HttpError(409, "This design was dropped and its deposits refunded.", "CANCELLED");

  const meta = await decisionMeta(design.campaign_id, id, "make");
  const { error } = await supabase.from("designs").update({ status: "producing" }).eq("id", id);
  if (error) throw error;
  await audit(user.id, "design.produced", "design", id, meta);
  return json({ ok: true });
});
