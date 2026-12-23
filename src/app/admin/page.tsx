import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isAdmin, requireDesigner } from "@/lib/auth";
import { adminClient } from "@/lib/supabase/admin";
import { creditsUsed } from "@/lib/tryon/credit-guard";
import { env, isClothsyMock } from "@/lib/env";
import { provider } from "@/lib/tryon/provider";
import { Wordmark } from "@/components/pw/brand";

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
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Credits used (ledger)" value={`${used} / ${env().CREDIT_HARD_STOP}`} />
        <Stat label="Clothsy credits left" value={remaining == null ? "–" : String(remaining)} />
        <Stat label="Latency p50" value={p50 ? `${(p50 / 1000).toFixed(1)} s` : "–"} />
        <Stat label="Latency p90" value={p90 ? `${(p90 / 1000).toFixed(1)} s` : "–"} />
      </div>
      <p className="body-sm flex items-center gap-2 text-muted">
        Provider:
        {isClothsyMock() ? (
          <span className="pw-badge pw-badge--info">Mock, no credits spent</span>
        ) : (
          <span className="pw-badge pw-badge--neutral">Clothsy</span>
        )}
      </p>
      <div className="pw-card overflow-x-auto">
        <table className="body-sm w-full text-left tabular-nums">
          <thead>
            <tr className="text-muted">
              <th className="px-4 py-2 font-medium">When</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Latency</th>
              <th className="px-4 py-2 font-medium">Error</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="px-4 py-2 whitespace-nowrap">{new Date(r.created_at).toLocaleString("en-NG")}</td>
                <td className="px-4 py-2">
                  <span
                    className={`pw-badge ${r.status === "done" ? "pw-badge--success" : r.status === "failed" ? "pw-badge--error" : "pw-badge--neutral"}`}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="px-4 py-2">{r.latency_ms ? `${(r.latency_ms / 1000).toFixed(1)} s` : ""}</td>
                <td className="px-4 py-2 text-error">{r.error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="pw-card">
      <div className="pw-card__body p-5!">
        <span className="overline text-muted">{label}</span>
        <span className="numeral text-[36px]! leading-[40px]!">{value}</span>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-8 px-4 py-8 sm:px-10 sm:py-12">
      <Wordmark size={24} />
      <h1 className="h1">Admin</h1>
      <Suspense
        fallback={
          <p role="status" className="body flex items-center gap-2 text-muted">
            <span className="pw-loader" aria-hidden="true" /> Loading…
          </p>
        }
      >
        <AdminStats />
      </Suspense>
    </main>
  );
}
