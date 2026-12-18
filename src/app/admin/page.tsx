import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isAdmin, requireDesigner } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { creditsUsed } from "@/lib/tryon/credit-guard";
import { env, isClothsyMock } from "@/lib/env";
import { provider } from "@/lib/tryon/provider";

export const metadata: Metadata = { title: "Admin" };

/** Screen 16: credits used, try-on latency, errors. */
async function AdminStats() {
  const { user } = await requireDesigner();
  if (!isAdmin(user.email)) notFound();

  const db = adminClient();
  const [used, remaining, { data: recent }] = await Promise.all([
    creditsUsed(),
    provider().credits?.().catch(() => null) ?? Promise.resolve(null),
    db
      .from("tryons")
      .select("id, status, latency_ms, error, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  const rows = (recent ?? []) as { id: string; status: string; latency_ms: number | null; error: string | null; created_at: string }[];
  const latencies = rows.map((r) => r.latency_ms).filter((n): n is number => n != null).sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length / 2)];
  const p90 = latencies[Math.floor(latencies.length * 0.9)];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Credits used (ledger)" value={`${used} / ${env().CREDIT_HARD_STOP}`} />
        <Stat label="Clothsy credits left" value={remaining == null ? "—" : String(remaining)} />
        <Stat label="Latency p50" value={p50 ? `${(p50 / 1000).toFixed(1)} s` : "—"} />
        <Stat label="Latency p90" value={p90 ? `${(p90 / 1000).toFixed(1)} s` : "—"} />
      </div>
      <p className="text-sm text-muted">Provider: {isClothsyMock() ? "mock (no credits spent)" : "Clothsy"}</p>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-muted">
            <th className="py-1">When</th>
            <th>Status</th>
            <th>Latency</th>
            <th>Error</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="py-1">{new Date(r.created_at).toLocaleString("en-NG")}</td>
              <td>{r.status}</td>
              <td>{r.latency_ms ? `${(r.latency_ms / 1000).toFixed(1)} s` : ""}</td>
              <td className="text-danger">{r.error}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-xl font-semibold">{value}</p>
    </div>
  );
}

export default function AdminPage() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
      <h1 className="mb-4 text-2xl font-semibold">Admin</h1>
      <Suspense fallback={<p className="text-muted">Loading…</p>}>
        <AdminStats />
      </Suspense>
    </main>
  );
}
