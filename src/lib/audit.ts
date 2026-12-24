import "server-only";
import { adminClient } from "@/lib/supabase/admin";

export type AuditAction =
  | "consent.given"
  | "photo.uploaded"
  | "photo.deleted"
  | "tryon.started"
  | "payment.paid"
  | "payment.failed"
  | "refund.requested"
  | "campaign.closed"
  | "design.produced"
  | "design.dropped"
  | "design.revised"
  | "judge.enabled";

export async function audit(actor: string, action: AuditAction, entity: string, entityId?: string, meta?: object) {
  const { error } = await adminClient()
    .from("audit_log")
    .insert({ actor, action, entity, entity_id: entityId ?? null, meta: meta ?? null } as never);
  if (error) console.error("[audit]", error.message);
}
