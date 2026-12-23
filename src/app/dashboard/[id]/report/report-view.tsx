"use client";

import { useCallback, useEffect, useState } from "react";
import { formatNaira, formatNairaShort } from "@/lib/format";
import type { DesignStats, Report } from "@/lib/report";
import { Alert, Loader } from "@/components/pw/brand";
import { CheckIcon, DownloadIcon, PrinterIcon } from "@/components/pw/icons";

/** F15/F16: live counts (polled every 5 s), threshold bars, recommendation, cancel + export. */
export function ReportView({ campaignId }: { campaignId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/campaigns/${campaignId}/report`, { cache: "no-store" });
    if (!res.ok) return setError((await res.json()).error ?? "Refresh the page to try again.");
    setError("");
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
    if (!res.ok) return setError(body.error ?? "Nothing was refunded. Try again.");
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

  if (!report) {
    return error ? (
      <Alert tone="error" title="The report didn’t load">
        <p>{error}</p>
      </Alert>
    ) : (
      <p role="status" className="body flex items-center gap-2 text-muted">
        <Loader /> Loading report…
      </p>
    );
  }

  const deposits = report.designs.reduce((s, d) => s + d.deposits, 0);
  const committed = report.designs.reduce((s, d) => s + d.committedNgn, 0);

  return (
    <div className="flex flex-col gap-8">
      {error && (
        <Alert tone="error" title="Something didn’t go through">
          <p>{error}</p>
        </Alert>
      )}

      <Recommendation report={report} csvHref={`/api/campaigns/${campaignId}/export.csv`} />

      <section aria-label="Totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Deposits" value={String(deposits)} />
        <Metric label="Committed" value={formatNairaShort(committed)} />
        <Metric label="Link opens" value={String(report.linkOpens)} />
        <Metric label="Customers" value={String(report.shoppers)} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="h3">Every design</h2>
        <ol className="grid gap-4 lg:grid-cols-2">
          {report.designs.map((d, i) => (
            <DesignRow key={d.id} rank={i + 1} d={d} onCancel={() => cancel(d.id, d.title)} />
          ))}
        </ol>
      </section>

      <div className="flex flex-wrap gap-2 print:hidden">
        <button className="pw-btn pw-btn--secondary" onClick={() => window.print()}>
          <PrinterIcon /> Print
        </button>
        <button className="pw-btn pw-btn--secondary" onClick={closeCampaign}>
          Close campaign
        </button>
      </div>
    </div>
  );
}

/** The only oxblood block on the page: an instruction, three facts, the threshold in words. */
function Recommendation({ report, csvHref }: { report: Report; csvHref: string }) {
  const active = report.designs.filter((d) => d.status !== "cancelled");
  const best = active[0];
  const next = active[1];
  const met = best && best.deposits >= best.threshold;

  let headline = "Nothing to make yet.";
  let detail = report.recommendation;
  if (best && best.score > 0) {
    headline = met ? `Make ${best.title} first.` : `No design has reached ${best.threshold} deposits yet.`;
    detail = met ? "" : `${best.title} is closest with ${best.deposits}.`;
  }
  const pct = best ? Math.min(100, Math.round((best.deposits / best.threshold) * 100)) : 0;

  return (
    <section className="pw-rec" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="overline">Production recommendation</span>
        <span className="body-sm">Updates live</span>
      </div>
      <h2 className="h1">{headline}</h2>
      {detail && <p className="body-lg">{detail}</p>}
      <span aria-hidden="true" className="pw-stitch w-24" />
      {best && best.score > 0 && (
        <>
          <div className="pw-rec__facts">
            <div>
              <span className="numeral">{best.deposits}</span>
              <p>confirmed deposits</p>
            </div>
            <div>
              <span className="numeral">{best.topSize ?? "–"}</span>
              <p>most requested size</p>
            </div>
            <div>
              <span className="numeral break-words italic">{best.topColour ?? "–"}</span>
              <p>leading colour</p>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div
              className="pw-progress"
              role="progressbar"
              aria-valuenow={best.deposits}
              aria-valuemin={0}
              aria-valuemax={best.threshold}
              aria-label={`${best.title}: ${best.deposits} of ${best.threshold} deposits`}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
            <p className="body-sm">
              {best.deposits} of {best.threshold} deposits · {met ? "threshold met" : `${best.threshold - best.deposits} to go`} ·{" "}
              {formatNaira(best.committedNgn)} committed
            </p>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <a className="pw-btn pw-btn--on-accent" href={csvHref}>
          <DownloadIcon /> Download production sheet
        </a>
        {next && (
          <span className="body-sm">
            Next: {next.title}, {next.deposits} deposit{next.deposits === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="pw-card">
      <div className="pw-card__body p-5!">
        <span className="overline text-muted">{label}</span>
        <span className="numeral">{value}</span>
      </div>
    </div>
  );
}

function DesignRow({ rank, d, onCancel }: { rank: number; d: DesignStats; onCancel: () => void }) {
  const cancelled = d.status === "cancelled";
  const met = d.deposits >= d.threshold;
  const pct = Math.min(100, Math.round((d.deposits / d.threshold) * 100));
  const funnel = [
    [d.tryons, "tried on"],
    [d.buy, "would buy"],
    [d.maybe, "maybe"],
    [d.no, "not for me"],
    [d.deposits, "deposits"],
  ] as const;

  return (
    <li className="pw-card">
      <div className={`pw-card__body gap-3! p-5! ${cancelled ? "opacity-60" : ""}`}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="title">
            <span className="collection-no mr-2 text-gold-text">No. {String(rank).padStart(2, "0")}</span>
            {d.title}
          </h3>
          {cancelled ? (
            <span className="pw-badge pw-badge--error">Cancelled</span>
          ) : met ? (
            <span className="pw-badge pw-badge--success">
              <CheckIcon /> Threshold met
            </span>
          ) : (
            <span className="pw-badge pw-badge--neutral">
              {d.deposits} of {d.threshold}
            </span>
          )}
        </div>
        <dl className="body-sm grid grid-cols-3 gap-2 sm:grid-cols-5">
          {funnel.map(([n, label]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-muted">{label}</dt>
              <dd className="h4 tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        <div
          className="pw-progress"
          role="progressbar"
          aria-valuenow={d.deposits}
          aria-valuemin={0}
          aria-valuemax={d.threshold}
          aria-label={`${d.deposits} of ${d.threshold} deposits`}
        >
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="body-sm text-muted">
          {d.deposits} of {d.threshold} deposits to produce · {formatNaira(d.committedNgn)} committed
          {d.topSize ? ` · mostly ${d.topSize}` : ""}
          {d.topColour ? ` in ${d.topColour}` : ""}
          {d.customCount ? ` · ${d.customCount} made to measure` : ""}
        </p>
        {!cancelled && (
          <button className="pw-btn pw-btn--destructive self-start print:hidden" onClick={onCancel}>
            Cancel and refund deposits
          </button>
        )}
      </div>
    </li>
  );
}
