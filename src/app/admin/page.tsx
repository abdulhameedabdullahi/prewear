import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isAdmin, requireDesigner } from "@/lib/auth";
import { adminClient, BUCKETS, SIGNED_URL_TTL } from "@/lib/supabase/admin";
import { backViewCredits, creditsUsed } from "@/lib/tryon/credit-guard";
import { env } from "@/lib/env";
import { activeProviderName, isMockJob, providerNamed } from "@/lib/tryon/provider";
import type { TryonChecks } from "@/lib/tryon/pipeline";
import { Monogram } from "@/components/pw/logo";
import { latencySummary, type Timings } from "@/lib/tryon/latency";
import { FIDELITY } from "@/lib/tryon/fidelity";
import { CREDITS_LOW_AT, PER_IP_PER_HOUR, PER_SHOPPER_PER_CAMPAIGN, PER_SHOPPER_PER_DESIGN } from "@/lib/tryon/caps";

export const metadata: Metadata = { title: "Admin" };

type Row = {
  id: string;
  status: string;
  latency_ms: number | null;
  error: string | null;
  created_at: string;
  clothsy_id: string | null;
  result_path: string | null;
  checks: TryonChecks | null;
  photos: { storage_path: string; deleted_at: string | null } | null;
  designs: { title: string; garment_image_path: string | null } | null;
};

/** Signed URLs for many files in one call per bucket. Missing files simply get no URL. */
async function signAll(bucket: string, paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  if (!unique.length) return new Map<string, string>();
  const { data } = await adminClient().storage.from(bucket).createSignedUrls(unique, SIGNED_URL_TTL);
  return new Map<string, string>((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl!]));
}

const statusBadge: Record<string, string> = {
  done: "pw-badge--success",
  failed: "pw-badge--error",
  suspect: "pw-badge--warning",
  pending: "pw-badge--neutral",
  queued: "pw-badge--neutral",
};

/** Screen 16: provider, credits, latency, and the last try-ons with their checks. */
async function AdminStats() {
  const { user } = await requireDesigner();
  if (!isAdmin(user.email)) notFound();

  const db = adminClient();
  const active = activeProviderName();
  const [used, remaining, { data: recent }, { data: timed }, { data: judges }, { count: judgeTryons }, backCredits, { count: backViews }] = await Promise.all([
    creditsUsed(),
    // Clothsy's balance whenever a key is set, even while the mock is active.
    env().CLOTHSY_API_KEY ? providerNamed("clothsy").credits!().catch(() => null) : Promise.resolve(null),
    db
      .from("tryons")
      .select(
        "id, status, latency_ms, error, created_at, clothsy_id, result_path, checks, photos(storage_path, deleted_at), designs(title, garment_image_path)",
      )
      .order("created_at", { ascending: false })
      .limit(50),
    // Real try-ons with stage timings, for p50/p90 per stage (sample data has none).
    db
      .from("tryons")
      .select("timings")
      .not("timings->accepted", "is", null)
      .order("created_at", { ascending: false })
      .limit(500),
    // Judge mode: every session that used the code, and the try-ons started under it.
    db
      .from("shoppers")
      .select("id, judge_at, campaigns(title)")
      .not("judge_at", "is", null)
      .order("judge_at", { ascending: false })
      .limit(20),
    db.from("tryons").select("id", { count: "exact", head: true }).eq("judge", true),
    // Back views: each a real try-on, counted in "Credits used" too, and shown apart here.
    backViewCredits(),
    db.from("tryons").select("id", { count: "exact", head: true }).eq("side", "back").neq("status", "failed"),
  ]);
  const stages = latencySummary(((timed ?? []) as { timings: Timings }[]).map((t) => t.timings));
  const secs = (ms: number | null) => (ms == null ? "–" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
  const all = (recent ?? []) as unknown as Row[];
  const latencies = all.map((r) => r.latency_ms).filter((n): n is number => n != null).sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length / 2)];
  const p90 = latencies[Math.floor(latencies.length * 0.9)];

  const rows = all.slice(0, 20);
  const [persons, garments, results] = await Promise.all([
    signAll(BUCKETS.photos, rows.map((r) => (r.photos?.deleted_at ? null : r.photos?.storage_path))),
    signAll(BUCKETS.garments, rows.map((r) => r.designs?.garment_image_path)),
    signAll(BUCKETS.results, rows.map((r) => r.result_path)),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label={used >= CREDITS_LOW_AT ? "Credits used · RUNNING LOW" : "Credits used (ledger)"}
          value={`${used} / ${env().CREDIT_HARD_STOP}`}
        />
        <Stat label="Clothsy credits left" value={remaining == null ? "–" : String(remaining)} />
        <Stat label="Credits used for back views" value={`${backCredits} (${backViews ?? 0} back views made)`} />
        <Stat label="Latency p50" value={p50 ? `${(p50 / 1000).toFixed(1)} s` : "–"} />
        <Stat label="Latency p90" value={p90 ? `${(p90 / 1000).toFixed(1)} s` : "–"} />
      </div>

      <div className="pw-card">
        <div className="pw-card__body gap-2! p-5!">
          <span className="overline text-muted">Active provider for new try-ons</span>
          <p className="body flex flex-wrap items-center gap-2">
            {active === "mock" ? (
              <>
                <span className="pw-badge pw-badge--warning">MOCK</span>
                Returns the garment image as the result. No credits spent.
                {process.env.NODE_ENV === "production" && " Refused in production except on the demo campaign."}
              </>
            ) : (
              <>
                <span className="pw-badge pw-badge--success">Clothsy</span>
                Real try-ons, 1 credit each.
              </>
            )}
          </p>
          <p className="body-sm text-muted">
            Set by CLOTHSY_MOCK and CLOTHSY_API_KEY; read on every try-on, so a change applies without a restart.
          </p>
        </div>
      </div>

      {used >= CREDITS_LOW_AT && (
        <p className="pw-alert pw-alert--warning body-sm">
          Demo credits running low: {used} used, warning from {CREDITS_LOW_AT}, try-ons stop at {env().CREDIT_HARD_STOP}. Shoppers
          see the same warning.
        </p>
      )}

      <div className="pw-card">
        <div className="pw-card__body gap-2! p-5!">
          <span className="overline text-muted">Limits</span>
          <p className="body-sm">
            {PER_SHOPPER_PER_DESIGN} per shopper per design · {PER_SHOPPER_PER_CAMPAIGN} per shopper per campaign ·{" "}
            {PER_IP_PER_HOUR} per IP per hour · campaign cap set per campaign · hard stop {env().CREDIT_HARD_STOP} credits.
          </p>
          <span className="overline mt-2 text-muted">Judge mode</span>
          <p className="body-sm">
            {env().JUDGE_CODE ? "On (JUDGE_CODE is set)." : "Off (JUDGE_CODE not set)."} {judges?.length ?? 0} session
            {judges?.length === 1 ? "" : "s"} used it; {judgeTryons ?? 0} try-on{judgeTryons === 1 ? "" : "s"} started in judge mode.
            It lifts only the two per-shopper caps.
          </p>
          {!!judges?.length && (
            <ul className="caption text-muted">
              {(judges as unknown as { id: string; judge_at: string; campaigns: { title: string } | null }[]).map((j) => (
                <li key={j.id}>
                  {new Date(j.judge_at).toLocaleString("en-NG")} · {j.campaigns?.title ?? "–"} · shopper {j.id.slice(0, 8)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <h2 className="h3">Where the time goes</h2>
      <p className="body-sm -mt-4 text-muted">
        Per stage, over the last {timed?.length ?? 0} real try-ons that reached Clothsy. “Clothsy processing” runs to the poll
        that first saw the result, so it includes up to one poll interval (2.5 s).
      </p>
      <div className="pw-card overflow-x-auto">
        <table className="body-sm w-full text-left tabular-nums">
          <thead>
            <tr className="text-muted">
              <th className="px-4 py-2 font-medium">Stage</th>
              <th className="px-4 py-2 font-medium">p50</th>
              <th className="px-4 py-2 font-medium">p90</th>
              <th className="px-4 py-2 font-medium">Try-ons</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => (
              <tr key={s.label} className={`border-t border-line ${s.label === "Total" ? "font-semibold" : ""}`}>
                <td className="px-4 py-2">{s.label}</td>
                <td className="px-4 py-2">{secs(s.p50)}</td>
                <td className="px-4 py-2">{secs(s.p90)}</td>
                <td className="px-4 py-2">{s.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="h3">Last {rows.length} try-ons</h2>
      <div className="pw-card overflow-x-auto">
        <table className="body-sm w-full text-left align-top tabular-nums">
          <thead>
            <tr className="text-muted">
              <th className="px-4 py-2 font-medium">When</th>
              <th className="px-4 py-2 font-medium">Provider</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Latency</th>
              <th className="px-4 py-2 font-medium">Checks</th>
              <th className="px-4 py-2 font-medium">Person · Garment · Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const mock = r.checks?.provider === "mock" || isMockJob(r.clothsy_id);
              return (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="px-4 py-3 whitespace-nowrap">
                    {new Date(r.created_at).toLocaleString("en-NG")}
                    <div className="caption text-muted">{r.designs?.title}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`pw-badge ${mock ? "pw-badge--warning" : "pw-badge--neutral"}`}>{mock ? "mock" : "clothsy"}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`pw-badge ${statusBadge[r.status] ?? "pw-badge--neutral"}`}>{r.status}</span>
                    {r.error && <div className="caption mt-1 max-w-48 text-error">{r.error}</div>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{r.latency_ms ? `${(r.latency_ms / 1000).toFixed(1)} s` : ""}</td>
                  <td className="px-4 py-3">
                    <ChecksSummary checks={r.checks} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <Thumb url={persons.get(r.photos?.storage_path ?? "")} label={r.photos?.deleted_at ? "deleted" : "person"} />
                      <Thumb url={garments.get(r.designs?.garment_image_path ?? "")} label="garment" />
                      <Thumb url={results.get(r.result_path ?? "")} label="result" />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One line per stage: inputs at start, the result report, what the shopper's browser saw. */
function ChecksSummary({ checks }: { checks: TryonChecks | null }) {
  if (!checks) return <span className="text-muted">No report (before checks existed)</span>;
  const { input, result, browser } = checks;
  return (
    <ul className="caption flex min-w-56 flex-col gap-1">
      {input && <li>Inputs passed · photo↔garment distance {String(input.distanceToGarment ?? "–")}</li>}
      {result ? (
        <>
          <li className={result.ok ? (result.reasons.length ? "text-warning" : "") : "text-error"}>
            {result.reasons.length ? result.reasons.join(", ") : "Result verified"} · Δgarment {result.distanceToGarment ?? "–"} · Δperson{" "}
            {result.distanceToPerson ?? "–"} · σ {result.stdev ?? "–"} · AI label {result.aiLabel.found ? "found" : "missing"}
          </li>
          <li>
            Colour ΔE2000 {result.colour ? `${result.colour.meanDeltaE} (${result.colour.box} box)` : "–"} · limit {FIDELITY.maxColourDeltaE}
          </li>
        </>
      ) : (
        <li className="text-muted">No result yet</li>
      )}
      {browser && (
        <li className={browser.flags?.length ? "text-warning" : ""}>
          Browser: {browser.personFound ? "person found" : "no person"} · silhouette drift{" "}
          {browser.silhouette ? `${Math.round(browser.silhouette.drift * 100)}%` : "–"} · limit {FIDELITY.maxSilhouetteDrift * 100}%
        </li>
      )}
    </ul>
  );
}

function Thumb({ url, label }: { url?: string; label: string }) {
  return (
    <figure className="flex w-16 flex-col items-center gap-1">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={label} referrerPolicy="no-referrer" className="h-20 w-16 rounded-sm border border-line object-cover" />
      ) : (
        <div className="h-20 w-16 rounded-sm border border-dashed border-line" aria-hidden="true" />
      )}
      <figcaption className="caption text-muted">{label}</figcaption>
    </figure>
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
      <Monogram size={32} />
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
