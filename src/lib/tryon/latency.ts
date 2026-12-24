// Latency per stage of a try-on, from the epoch-ms timestamps in tryons.timings. Pure.

/** The stages, in the order they happen. "ready" is when our poll first saw the result. */
export const STAGES = [
  "submitted",
  "uploaded",
  "checked",
  "requested",
  "accepted",
  "first_poll",
  "ready",
  "downloaded",
  "post_checked",
  "shown",
] as const;
export type Stage = (typeof STAGES)[number];
export type Timings = Partial<Record<Stage, number>>;

/** Each step between two stages, as shown on the admin page. */
export const STEPS: { label: string; from: Stage; to: Stage }[] = [
  { label: "Photo upload", from: "submitted", to: "uploaded" },
  { label: "Our input checks", from: "uploaded", to: "checked" },
  { label: "Queue wait", from: "checked", to: "requested" },
  { label: "Clothsy accepts", from: "requested", to: "accepted" },
  { label: "Clothsy processing (to our poll)", from: "accepted", to: "ready" },
  { label: "Download result", from: "ready", to: "downloaded" },
  { label: "Our result checks", from: "downloaded", to: "post_checked" },
  { label: "Reveal on the phone", from: "post_checked", to: "shown" },
  { label: "Total", from: "submitted", to: "shown" },
];

/** Milliseconds per step; a step is missing when either end wasn't recorded. */
export function stepDurations(t: Timings): Partial<Record<string, number>> {
  const out: Partial<Record<string, number>> = {};
  for (const s of STEPS) {
    const a = t[s.from];
    const b = t[s.to];
    if (a != null && b != null && b >= a) out[s.label] = b - a;
  }
  return out;
}

/** Nearest-rank percentile (p in 0–100) of the values, or null with none. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

/** p50 and p90 for every step across many try-ons. */
export function latencySummary(all: Timings[]) {
  return STEPS.map((s) => {
    const values = all.map((t) => stepDurations(t)[s.label]).filter((v): v is number => v != null);
    return { label: s.label, n: values.length, p50: percentile(values, 50), p90: percentile(values, 90) };
  });
}
