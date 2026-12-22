import { ApiError } from "./auth";

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();
let lastPruneAt = 0;

function pruneStale(now: number, maxWindowMs: number) {
  if (now - lastPruneAt < 60_000) return;
  lastPruneAt = now;
  const cutoff = now - maxWindowMs;
  for (const [key, bucket] of buckets.entries()) {
    const kept = bucket.timestamps.filter((t) => t > cutoff);
    if (kept.length === 0) buckets.delete(key);
    else bucket.timestamps = kept;
  }
}

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now(),
  message = "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút."
): { remaining: number; resetAt: number } {
  pruneStale(now, Math.max(windowMs, 300_000));
  const cutoff = now - windowMs;
  const existing = buckets.get(key);
  const kept = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

  if (kept.length >= maxRequests) {
    const oldest = kept[0] ?? now;
    buckets.set(key, { timestamps: kept });
    throw new ApiError(message, 429, `RATE_LIMITED:${Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))}`);
  }

  kept.push(now);
  buckets.set(key, { timestamps: kept });
  return { remaining: maxRequests - kept.length, resetAt: kept[0]! + windowMs };
}

export function resetRateLimits() {
  buckets.clear();
  lastPruneAt = 0;
}
