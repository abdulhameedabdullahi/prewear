// The try-on start queue: pure parts (limits and the wait estimate), unit-tested. The claiming
// itself is the claim_tryon_starts() database function, so concurrent requests share one limit.

/** Clothsy allows 12 try-on starts per minute per account; we never send more. */
export const CLOTHSY_STARTS_PER_MINUTE = 12;

/** The window the limit applies to. */
export const START_WINDOW_MS = 60_000;

/** Most queued try-ons one request starts, so a single poll never blocks for long. */
export const START_BATCH = 4;

/** A claimed start that never finished (the request died) is retried after this long. */
export const STALE_CLAIM_SECONDS = 120;

/** Starts that fail on Clothsy's side (UNAVAILABLE, INTERNAL_ERROR, START_FAILED) are retried, same key, up to this many attempts. */
export const MAX_START_ATTEMPTS = 3;

/** The mock try-on "finishes" this long after it was started. */
export const MOCK_TRYON_MS = 5_000;

/**
 * Is a mock try-on ready? Decided from its own row (when it was started), never from server
 * memory: on Vercel a poll often lands on another server instance than the start.
 */
export const mockReady = (startedAt: number, now: number) => now - startedAt >= MOCK_TRYON_MS;

/** Wait before retrying a failed start: attempt 1 → 2 s, 2 → 4 s. */
export const retryDelayMs = (attempt: number) => 1000 * 2 ** attempt;

/** RATE_LIMITED without a Retry-After header: wait this long. */
export const DEFAULT_RETRY_AFTER_SECONDS = 10;

/**
 * About how long until a queued try-on starts, in seconds.
 * @param position how many queued try-ons are ahead of it (0 = next)
 * @param recentStarts when the starts in the last minute happened (epoch ms)
 */
export function queueEtaSeconds(position: number, recentStarts: number[], now: number, limit = CLOTHSY_STARTS_PER_MINUTE) {
  const recent = recentStarts.filter((t) => now - t < START_WINDOW_MS).sort((a, b) => a - b);
  const free = Math.max(0, limit - recent.length);
  if (position < free) return 0;
  // Each start frees its slot a minute later; later waves wait whole extra minutes.
  const k = position - free;
  const wave = Math.floor(k / limit);
  const i = k % limit;
  const freesAt = i < recent.length ? recent[i] + START_WINDOW_MS : now + START_WINDOW_MS;
  return Math.max(1, Math.ceil((freesAt - now + wave * START_WINDOW_MS) / 1000));
}
