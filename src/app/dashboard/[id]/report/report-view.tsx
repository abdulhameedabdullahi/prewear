"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { formatNaira, formatNairaShort } from "@/lib/format";
import { EFFECT_LABEL, PRICE_RECHECK, cashGap, productionWhatsappLink, type DesignStats, type Report } from "@/lib/report";
import { MIN_TRYONS_FOR_STATS, verdictHeadline, type VerdictKind } from "@/lib/verdict";
import type { Depositor } from "@/app/api/designs/[id]/deposits/route";
import { Alert, Loader } from "@/components/pw/brand";
import { CheckIcon, DownloadIcon, MessageIcon, PrinterIcon } from "@/components/pw/icons";
import { SIMULATED_DEPOSIT, SIMULATED_REFUND } from "@/lib/honesty";
import { PieceTable } from "@/components/pw/piece-table";
import { SIZE_GROUP_MIN_ANSWERS } from "@/lib/sizes";

type Action = "make" | "change" | "drop";

/** F15/F16: live counts (polled every 5 s), a verdict and a one-tap action per design, export. */
export function ReportView({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{ design: DesignStats; action: Action } | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function run() {
    if (!pending) return;
    const { design, action } = pending;
    setBusy(true);
    const path = { make: "produce", drop: "cancel", change: "revise" }[action];
    const res = await fetch(`/api/designs/${design.id}/${path}`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    setPending(null);
    if (!res.ok) return setError(body.error ?? "Nothing was changed. Try again.");
    if (action === "change") return router.push(`/dashboard/${body.campaignId}`);
    if (action === "drop" && body.refundsFailed) {
      setError(`${body.refundsFailed} refund request${body.refundsFailed === 1 ? "" : "s"} failed. Drop it again to retry them.`);
    }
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

  const pieces = report.designs.reduce((s, d) => s + d.pieces, 0);
  const depositors = report.designs.reduce((s, d) => s + d.depositors, 0);
  const committed = report.designs.reduce((s, d) => s + d.committedNgn, 0);
  const sample = report.sample;

  return (
    <div className="flex flex-col gap-8">
      {sample && (
        <Alert tone="warning" title="Sample data">
          <p>
            This is the demo campaign. Its shoppers, answers and deposits are seeded examples, not real people. Every number
            marked “Sample data” comes from them.
          </p>
        </Alert>
      )}
      {error && (
        <Alert tone="error" title="Something didn’t go through">
          <p>{error}</p>
        </Alert>
      )}

      <Recommendation report={report} csvHref={`/api/campaigns/${campaignId}/export.csv`} />

      <section aria-label="Totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Metric label="Pieces reserved" value={`${pieces}`} note={`from ${depositors} ${depositors === 1 ? "person" : "people"}`} sample={sample} />
        <Metric label="Committed" value={formatNairaShort(committed)} sample={sample} />
        <Metric label="Link opens" value={String(report.linkOpens)} sample={sample} />
        <Metric label="Customers" value={String(report.shoppers)} sample={sample} />
      </section>
      <p className="body-sm -mt-2 flex items-center gap-2 text-muted">
        <span className="pw-badge pw-badge--info">Test mode</span>
        {SIMULATED_DEPOSIT}: every deposit and refund here is a Paystack test-mode payment.
      </p>

      <section className="flex flex-col gap-4">
        <h2 className="h3">Every design</h2>
        <ol className="grid gap-4 lg:grid-cols-2">
          {report.designs.map((d, i) => (
            <DesignCard
              key={d.id}
              rank={i + 1}
              d={d}
              report={report}
              csvHref={`/api/campaigns/${campaignId}/export.csv`}
              onAction={(action) => setPending({ design: d, action })}
            />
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

      <ConfirmDialog pending={pending} report={report} busy={busy} onCancel={() => setPending(null)} onConfirm={run} />
    </div>
  );
}

/** On a demo campaign, beside every number: the shoppers behind it are seeded, not real. */
function SampleTag({ show }: { show: boolean }) {
  return show ? <span className="pw-badge pw-badge--warning">Sample data</span> : null;
}

/** The only oxblood block on the page: every verdict in one line, then the leading design's facts. */
function Recommendation({ report, csvHref }: { report: Report; csvHref: string }) {
  const active = report.designs.filter((d) => d.status !== "cancelled");
  const best = active[0];
  const next = active[1];
  const met = best && best.pieces >= best.target;
  const headline = verdictHeadline(report.designs);
  const pct = best ? Math.min(100, Math.round((best.pieces / best.target) * 100)) : 0;

  return (
    <section className="pw-rec" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="overline">Production recommendation</span>
        <span className="flex items-center gap-2">
          <SampleTag show={report.sample} />
          <span className="body-sm">Updates live</span>
        </span>
      </div>
      <h2 className="h1">{headline}</h2>
      {(!best || best.score === 0) && <p className="body-lg">{report.recommendation}</p>}
      <span aria-hidden="true" className="pw-stitch w-24" />
      {best && best.score > 0 && (
        <>
          <p className="body-sm">Leading design: {best.title}</p>
          <div className="pw-rec__facts">
            <div>
              <span className="numeral">{best.pieces}</span>
              <p>pieces reserved</p>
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
              aria-valuenow={best.pieces}
              aria-valuemin={0}
              aria-valuemax={best.target}
              aria-label={`${best.title}: ${best.pieces} of ${best.target} pieces`}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
            <p className="body-sm">
              {best.pieces} of {best.target} pieces · {met ? "target met" : `${best.target - best.pieces} to go`} ·{" "}
              {formatNaira(best.committedNgn)} collected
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
            Next: {next.title}, {next.pieces} piece{next.pieces === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </section>
  );
}

function Metric({ label, value, note, sample }: { label: string; value: string; note?: string; sample: boolean }) {
  return (
    <div className="pw-card">
      <div className="pw-card__body p-5!">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="overline text-muted">{label}</span>
          <SampleTag show={sample} />
        </span>
        <span className="numeral">{value}</span>
        {note && <span className="body-sm text-muted">{note}</span>}
      </div>
    </div>
  );
}

const actionFor: Partial<Record<VerdictKind, Action>> = { make: "make", change: "change", drop: "drop" };
const actionLabel: Record<Action, string> = {
  make: "Make it",
  change: "Change it: create a v2",
  drop: "Drop and refund deposits",
};
const actionClass: Record<Action, string> = {
  make: "pw-btn--primary",
  change: "pw-btn--primary",
  drop: "pw-btn--destructive",
};

function DesignCard({
  rank,
  d,
  report,
  csvHref,
  onAction,
}: {
  rank: number;
  d: DesignStats;
  report: Report;
  csvHref: string;
  onAction: (a: Action) => void;
}) {
  const sample = report.sample;
  const producing = d.status === "producing";
  const cancelled = d.status === "cancelled";
  const recommended = actionFor[d.verdict.kind];
  // "Target at risk" suggests Change or Drop, so both are shown straight away.
  const suggested: Action[] = recommended ? [recommended] : d.verdict.kind === "at_risk" ? ["change", "drop"] : [];
  const others = (["make", "change", "drop"] as Action[]).filter((a) => !suggested.includes(a));
  const pct = Math.min(100, Math.round((d.pieces / d.target) * 100));
  const showCashGap = producing || (!cancelled && d.verdict.kind === "make");
  // Reaction statistics need MIN_TRYONS_FOR_STATS valid try-ons; deposits always show.
  const funnel = [
    [d.saw, "saw it"],
    [d.tryons, "valid try-ons"],
    ...(d.statsEnough
      ? ([
          [d.buy, "would buy"],
          [d.maybe, "maybe"],
          [d.no, "not for me"],
        ] as const)
      : []),
  ] as const;

  return (
    <li className="pw-card">
      <div className="pw-card__body gap-3! p-5!">
        <div className="flex items-start justify-between gap-3">
          <h3 className="title">
            <span className="collection-no mr-2 text-gold-text">No. {String(rank).padStart(2, "0")}</span>
            {d.title}
          </h3>
          {producing ? (
            <span className="pw-badge pw-badge--success">
              <CheckIcon /> In production
            </span>
          ) : cancelled ? (
            <span className="pw-badge pw-badge--error">Dropped</span>
          ) : (
            <span className={`pw-badge pw-badge--${d.verdict.tone}`}>{d.verdict.label}</span>
          )}
        </div>

        {d.tryonBlocked && (
          <Alert tone="error" title="Shoppers can’t try this on">
            <p>The try-on service couldn’t use its photo. Replace it from the campaign page to turn try-ons back on.</p>
          </Alert>
        )}

        {!producing && !cancelled && (
          <p className="body flex flex-wrap items-baseline gap-2">
            <span>{d.verdict.reason}</span>
            <SampleTag show={sample} />
          </p>
        )}

        <div className="flex flex-col gap-1 rounded-md bg-sunken p-3">
          <span className="flex flex-wrap items-center gap-2">
            <span className="overline text-muted">Sample vs. you</span>
            <SampleTag show={sample} />
          </span>
          <p className="caption text-muted">{EFFECT_LABEL}</p>
          <EffectBySize d={d} />
        </div>

        <SizeCurve d={d} sample={sample} />
        <WantedColours d={d} sample={sample} />

        <dl className="body-sm grid grid-cols-3 gap-2 sm:grid-cols-4">
          {funnel.map(([n, label]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-muted">{label}</dt>
              <dd className="h4 tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        {!d.statsEnough && (
          <p className="body-sm text-muted">
            Not enough data yet for the reaction statistics: {d.tryons} of {MIN_TRYONS_FOR_STATS} valid try-ons.
          </p>
        )}
        <p className="body-sm flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Shared by shoppers: {d.shared}</span>
          <span className="text-muted">Saved by shoppers: {d.saved}</span>
          <SampleTag show={sample} />
        </p>
        <dl className="body-sm grid grid-cols-2 gap-2">
          <div className="flex flex-col-reverse">
            <dt className="text-muted">pieces reserved (of {d.target})</dt>
            <dd className="h4 tabular-nums">{d.pieces}</dd>
          </div>
          <div className="flex flex-col-reverse">
            <dt className="text-muted">{d.depositors === 1 ? "person" : "people"} with deposits</dt>
            <dd className="h4 tabular-nums">{d.depositors}</dd>
          </div>
        </dl>
        <div
          className="pw-progress"
          role="progressbar"
          aria-valuenow={d.pieces}
          aria-valuemin={0}
          aria-valuemax={d.target}
          aria-label={`${d.pieces} of ${d.target} pieces`}
        >
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="body-sm flex flex-wrap items-center gap-x-1 gap-y-1 text-muted">
          <span>
            {d.pieces} of {d.target} pieces to produce (minimum order {d.minOrder}, break-even {d.breakEven}) ·{" "}
            {formatNaira(d.committedNgn)} collected
            {d.topSize ? ` · mostly ${d.topSize}` : ""}
            {d.topColour ? ` in ${d.topColour}` : ""}
            {d.customCount ? ` · ${d.customCount} made to measure` : ""}
          </span>
          <SampleTag show={sample} />
        </p>

        {showCashGap && (
          <div className="flex flex-col gap-1 rounded-md border border-line p-3">
            <span className="flex flex-wrap items-center gap-2">
              <span className="overline text-muted">Cash gap</span>
              <SampleTag show={sample} />
            </span>
            <p className="body">{cashGap(d)}</p>
            <p className="body-sm text-muted">{PRICE_RECHECK}</p>
            <PieceTable matrix={d.pieceMatrix} />
          </div>
        )}

        {producing && <ProductionPanel designId={d.id} csvHref={csvHref} refresh={report} />}
        {cancelled && <RefundPanel designId={d.id} refresh={report} />}

        {!producing && !cancelled && (
          <div className="flex flex-col gap-2 print:hidden">
            {suggested.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {suggested.map((a) => (
                  <button
                    key={a}
                    className={`pw-btn ${recommended ? actionClass[a] : a === "drop" ? "pw-btn--destructive" : "pw-btn--secondary"}`}
                    onClick={() => onAction(a)}
                  >
                    {actionLabel[a]}
                  </button>
                ))}
              </div>
            )}
            <details className="body-sm">
              <summary className="cursor-pointer text-muted">
                {suggested.length ? "Decide differently" : "Decide now anyway"}
              </summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {others.map((a) => (
                  <button key={a} className="pw-btn pw-btn--secondary" onClick={() => onAction(a)}>
                    {actionLabel[a]}
                  </button>
                ))}
              </div>
            </details>
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * "Sample vs. you", for everyone or one size group (by the size shoppers said they wear). Size
 * groups show raw counts only, and nothing below SIZE_GROUP_MIN_ANSWERS shoppers.
 */
function EffectBySize({ d }: { d: DesignStats }) {
  const [group, setGroup] = useState<string>("all");
  const g = d.sizeGroups.find((x) => x.key === group);
  return (
    <>
      <div className="pw-seg self-start" role="group" aria-label="Size group">
        <button type="button" aria-pressed={group === "all"} onClick={() => setGroup("all")}>
          All sizes
        </button>
        {d.sizeGroups.map((x) => (
          <button key={x.key} type="button" aria-pressed={group === x.key} onClick={() => setGroup(x.key)}>
            {x.label}
          </button>
        ))}
      </div>
      {g ? (
        <>
          <p className="body-sm">{g.summary}</p>
          <p className="caption text-muted">
            Raw counts only, by the size shoppers said they usually wear. Under {SIZE_GROUP_MIN_ANSWERS} answers we don’t
            show a breakdown.
          </p>
        </>
      ) : (
        <>
          <p className="body-sm">{d.effect.summary}</p>
          {d.effect.noValidTryon > 0 && (
            <p className="caption text-muted">
              Not counted: {d.effect.noValidTryon} who rated the sample photo but never saw a try-on that passed our checks.
            </p>
          )}
          {d.effect.depositsLine && <p className="body-sm font-semibold">{d.effect.depositsLine}</p>}
        </>
      )}
    </>
  );
}

/** Would buy and pieces reserved per size, as bars with the numbers written out (not colour alone). */
function SizeCurve({ d, sample }: { d: DesignStats; sample: boolean }) {
  const rows = d.sizeCurve;
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.pieces, r.wouldBuy)));
  const any = rows.some((r) => r.pieces || r.wouldBuy);
  const width = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line p-3">
      <span className="flex flex-wrap items-center gap-2">
        <span className="overline text-muted">Size curve</span>
        <SampleTag show={sample} />
      </span>
      {!any ? (
        <p className="body-sm text-muted">No sizes yet. Shoppers can say their usual size before the try-on, and each deposit records one.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={`Size curve for ${d.title}`}>
          {rows.map((r) => (
            <li key={r.size} className="grid grid-cols-[3rem_1fr] items-start gap-2">
              <span className="body-sm font-semibold tabular-nums">{r.size}</span>
              <div className="flex flex-col gap-1">
                <span aria-hidden="true" className="block h-2.5 rounded-sm bg-accent" style={{ width: width(r.pieces), minWidth: r.pieces ? 4 : 0 }} />
                <span aria-hidden="true" className="block h-1.5 rounded-sm bg-line-strong" style={{ width: width(r.wouldBuy), minWidth: r.wouldBuy ? 4 : 0 }} />
                <span className="caption text-muted">
                  {r.pieces} reserved · {r.wouldBuy} would buy
                  {r.isSample && <strong className="text-ink"> · your sample size</strong>}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="caption text-muted">
        Thick bar: pieces reserved. Thin bar: shoppers who’d buy, by the size they said they wear. Nobody’s size is guessed
        from a photo.
      </p>
      {!d.sampleSize && <p className="caption text-muted">Add the sample size to this design to compare demand with it.</p>}
      {d.sizeNote && (
        <Alert tone="warning" title="Demand sits away from your sample size">
          <p>{d.sizeNote}</p>
        </Alert>
      )}
    </div>
  );
}

/**
 * "Colours customers want": what interested shoppers marked as "This is the colour I'd buy",
 * offered colours and suggested ones (grouped by the nearest named colour), counts only.
 */
function WantedColours({ d, sample }: { d: DesignStats; sample: boolean }) {
  const rows = d.wantedColours;
  const max = Math.max(1, ...rows.map((r) => r.shoppers));
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line p-3">
      <span className="flex flex-wrap items-center gap-2">
        <span className="overline text-muted">Colours customers want</span>
        <SampleTag show={sample} />
      </span>
      {!rows.length ? (
        <p className="body-sm text-muted">
          No colour choices yet. After their try-on, shoppers can preview any colour and mark the one they’d buy.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={`Colours customers want for ${d.title}`}>
          {rows.map((r) => (
            <li key={r.name} className="flex flex-col gap-1">
              <span className="body-sm flex flex-wrap items-center gap-2">
                <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full border border-line-strong" style={{ background: r.hex ?? "transparent" }} />
                <strong>{r.name}</strong>
                {!r.offered && <span className="pw-badge pw-badge--warning">not offered yet</span>}
                <span className="text-muted">
                  : {r.shoppers} shopper{r.shoppers === 1 ? "" : "s"}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`block h-1.5 rounded-sm ${r.offered ? "bg-line-strong" : "bg-accent"}`}
                style={{ width: `${(r.shoppers / max) * 100}%`, minWidth: 4 }}
              />
            </li>
          ))}
        </ul>
      )}
      <p className="caption text-muted">
        From shoppers who said “I’d buy this” or “Maybe”. Suggested colours are grouped by the nearest named colour.
      </p>
    </div>
  );
}

/** Depositors on one design, refreshed with the report so refund statuses update live. */
function useDepositors(designId: string, refresh: unknown) {
  const [data, setData] = useState<{ brand: string; design: { title: string }; depositors: Depositor[] } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/designs/${designId}/deposits`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => live && body && setData(body));
    return () => {
      live = false;
    };
  }, [designId, refresh]);
  return data;
}

function ProductionPanel({ designId, csvHref, refresh }: { designId: string; csvHref: string; refresh: unknown }) {
  const data = useDepositors(designId, refresh);
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-wrap gap-2 print:hidden">
        <a className="pw-btn pw-btn--secondary" href={csvHref}>
          <DownloadIcon /> Production sheet (CSV)
        </a>
        <a className="pw-btn pw-btn--secondary" href={csvHref.replace(/\/api\/campaigns\/([^/]+)\/export\.csv$/, "/dashboard/$1/production")}>
          <PrinterIcon /> Printable sheet
        </a>
      </div>
      <h4 className="h4">Tell your depositors</h4>
      <p className="body-sm text-muted">Each button opens WhatsApp with the message ready. Nothing is sent until you press send.</p>
      {!data ? (
        <p role="status" className="body-sm flex items-center gap-2 text-muted">
          <Loader /> Loading depositors…
        </p>
      ) : data.depositors.length === 0 ? (
        <p className="body-sm text-muted">No deposits on this design yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {data.depositors.map((p) => {
            const href = productionWhatsappLink(p.phone, {
              design: data.design.title,
              brand: data.brand,
              deposit: formatNaira(p.amountNgn),
            });
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-col">
                  <span className="body">{p.name ?? "Customer"}</span>
                  <span className="body-sm text-muted">
                    {[
                      `${p.quantity} piece${p.quantity === 1 ? "" : "s"}`,
                      formatNaira(p.amountNgn),
                      p.custom ? "Made to measure" : p.size,
                      p.colour,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {href ? (
                  <a className="pw-btn pw-btn--secondary" href={href} target="_blank" rel="noreferrer">
                    <MessageIcon /> WhatsApp
                  </a>
                ) : (
                  <span className="body-sm text-muted">{p.email ?? "No phone number"}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RefundPanel({ designId, refresh }: { designId: string; refresh: unknown }) {
  const data = useDepositors(designId, refresh);
  if (!data) return null;
  if (data.depositors.length === 0) return <p className="body-sm text-muted">There were no deposits to refund.</p>;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <h4 className="h4">Refunds</h4>
      <ul className="flex flex-col divide-y divide-line">
        {data.depositors.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="body">
              {p.name ?? "Customer"} · {formatNaira(p.amountNgn)}
            </span>
            {p.status === "refunded" ? (
              <span className="pw-badge pw-badge--success">
                <CheckIcon /> {SIMULATED_REFUND}
              </span>
            ) : p.refundError ? (
              <span className="pw-badge pw-badge--error" title={p.refundError}>
                Refund failed
              </span>
            ) : p.refundRequestedAt ? (
              <span className="pw-badge pw-badge--info">Refund requested</span>
            ) : (
              <span className="pw-badge pw-badge--neutral">Not refunded yet</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const verb: Record<Action, string> = { make: "make it", change: "change it", drop: "drop it" };

/** States exactly what the action will do before it happens. */
function ConfirmDialog({
  pending,
  report,
  busy,
  onCancel,
  onConfirm,
}: {
  pending: { design: DesignStats; action: Action } | null;
  report: Report;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (pending && !dlg.open) dlg.showModal();
    if (!pending && dlg.open) dlg.close();
  }, [pending]);

  let title = "";
  let points: ReactNode[] = [];
  let confirm = "";
  if (pending) {
    const { design: d, action } = pending;
    const deps = `${d.pieces} reserved piece${d.pieces === 1 ? "" : "s"} from ${d.depositors} ${d.depositors === 1 ? "person" : "people"}`;
    if (action === "make") {
      title = `Make ${d.title}?`;
      confirm = "Mark as In production";
      points = [
        <>Marks {d.title} as “In production”.</>,
        <>Opens the production sheet for its {deps}.</>,
        <>Lists each depositor with a WhatsApp button and a ready message. Nothing is sent automatically.</>,
      ];
    } else if (action === "drop") {
      title = `Drop ${d.title}?`;
      confirm = d.depositors ? `Drop and refund ${formatNaira(d.committedNgn)}` : "Drop it";
      points = [
        d.depositors ? (
          <>
            Refunds every deposit on it ({deps}), <strong>{formatNaira(d.committedNgn)}</strong> in total. {SIMULATED_REFUND}: no
            real money moves.
            {report.sample && " These are sample deposits, so no money moves."}
          </>
        ) : (
          <>There are no deposits to refund.</>
        ),
        <>Removes {d.title} from your campaign page.</>,
        <>This can’t be undone.</>,
      ];
    } else {
      title = `Make a v2 of ${d.title}?`;
      confirm = "Create the v2 draft";
      points = [
        <>Creates a draft campaign, “{report.campaign.title} — v2”, with a copy of {d.title}.</>,
        <>Pins this reason at the top so you can change its colour, price or length: “{d.verdict.reason}”</>,
        <>{d.title} stays here unchanged until you choose Make or Drop on it.</>,
      ];
    }
  }
  const override = pending && actionFor[pending.design.verdict.kind] !== pending.action;

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onCancel}
      onClick={(e) => e.target === ref.current && !busy && onCancel()}
      className="m-auto w-[calc(100%-2rem)] max-w-[480px] rounded-lg border border-line bg-raised p-0 text-ink shadow-[var(--shadow-float)] backdrop:bg-[rgb(37_33_31/0.45)]"
    >
      {pending && (
        <div className="flex flex-col gap-4 p-6">
          <h2 className="h3">{title}</h2>
          {override && (
            <Alert tone="warning" title={`The verdict is “${pending.design.verdict.label}”`}>
              <p>
                {pending.design.verdict.reason} You’re choosing to {verb[pending.action]} anyway.
              </p>
            </Alert>
          )}
          <p className="body">This will:</p>
          <ul className="body flex list-disc flex-col gap-1.5 pl-5">
            {points.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <button className="pw-btn pw-btn--secondary" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <button
              className={`pw-btn ${pending.action === "drop" ? "pw-btn--destructive" : "pw-btn--primary"}`}
              onClick={onConfirm}
              disabled={busy}
              aria-busy={busy}
            >
              {busy && <Loader />}
              {confirm}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
