"use client";

import { useCallback, useEffect, useState } from "react";
import { formatNaira } from "@/lib/format";
import type { Report } from "@/lib/report";

/** F15/F16: live counts (polled every 5 s), threshold bars, recommendation, cancel + export. */
export function ReportView({ campaignId }: { campaignId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/campaigns/${campaignId}/report`, { cache: "no-store" });
    if (!res.ok) return setError((await res.json()).error ?? "Could not load the report");
    setReport(await res.json());
  }, [campaignId]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  async function cancel(designId: string, title: string) {
    if (!window.confirm(`Cancel "${title}" and refund every deposit on it?`)) return;
    const res = await fetch(`/api/designs/${designId}/cancel`, { method: "POST" });
    const body = await res.json();
    if (!res.ok) return setError(body.error ?? "Could not cancel");
    load();
  }

  async function closeCampaign() {
    await fetch(`/api/campaigns/${campaignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close" }),
    });
    load();
  }

  if (error) return <p className="text-danger">{error}</p>;
  if (!report) return <p className="text-muted">Loading report…</p>;

  return (
    <div className="flex flex-col gap-5">
      <section className="card border-accent bg-accent/5" aria-live="polite">
        <p className="text-sm font-semibold text-accent uppercase">Recommendation</p>
        <p className="mt-1 text-lg font-medium">{report.recommendation}</p>
      </section>

      <p className="text-sm text-muted">
        {report.linkOpens} link opens · {report.shoppers} customers
      </p>

      <ol className="flex flex-col gap-3">
        {report.designs.map((d, i) => {
          const pct = Math.min(100, Math.round((d.deposits / d.threshold) * 100));
          return (
            <li key={d.id} className={`card flex flex-col gap-2 ${d.status === "cancelled" ? "opacity-50" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">
                  #{i + 1} {d.title}
                  {d.status === "cancelled" && <span className="ml-2 text-sm text-danger">cancelled</span>}
                </h2>
                <span className="text-sm text-muted">{formatNaira(d.committedNgn)} committed</span>
              </div>
              <p className="text-sm text-muted">
                {d.tryons} try-ons · {d.buy} buy · {d.maybe} maybe · {d.no} no · {d.deposits} deposits
                {d.customCount ? ` · ${d.customCount} made to measure` : ""}
              </p>
              <div
                className="h-3 overflow-hidden rounded-full bg-background"
                role="progressbar"
                aria-valuenow={d.deposits}
                aria-valuemax={d.threshold}
                aria-label={`${d.deposits} of ${d.threshold} deposits`}
              >
                <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-muted">
                {d.deposits}/{d.threshold} deposits to produce
                {d.topSize ? ` · mostly ${d.topSize}` : ""}
                {d.topColour ? ` in ${d.topColour}` : ""}
              </p>
              {d.status !== "cancelled" && (
                <button className="btn-ghost self-start text-sm" onClick={() => cancel(d.id, d.title)}>
                  Cancel design and refund deposits
                </button>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap gap-2">
        <a className="btn-primary" href={`/api/campaigns/${campaignId}/export.csv`}>
          Download production sheet (CSV)
        </a>
        <button className="btn-ghost" onClick={() => window.print()}>
          Print
        </button>
        <button className="btn-ghost" onClick={closeCampaign}>
          Close campaign
        </button>
      </div>
    </div>
  );
}
