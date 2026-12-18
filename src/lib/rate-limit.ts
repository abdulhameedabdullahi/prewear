import "server-only";
import { HttpError } from "@/lib/http";

// Fixed-window limiter. In-memory, so per serverless instance: good enough to blunt
// abuse during the demo; the hard credit stop in the DB is the real guarantee.
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (++b.count > limit) {
    throw new HttpError(429, "Too many requests. Please wait a minute and try again.", "RATE_LIMITED");
  }
}
