/**
 * A fixed-window rate limiter, in memory.
 *
 * The analyse endpoint spends real money per call: two model providers, a
 * market data provider and a classifier. Without a limit, one loop from one
 * visitor drains the Gemini quota for everybody.
 *
 * ponytail: per instance and per window, no dependency. On Vercel a second
 * instance gets its own counter, so the effective ceiling is the limit times
 * the number of live instances. That is loose, and it is still the difference
 * between "a script empties the quota in a minute" and "it does not". Swap in a
 * shared store when the app has enough traffic for the looseness to cost money.
 */

type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();

/**
 * A ceiling on a map that exists to protect the process. Without it, a burst of
 * unique keys turns the limiter into the memory problem it was added to prevent.
 */
const MAX_KEYS = 10_000;

/** Small enough that a person cannot notice, low enough that a script cannot drain a quota. */
export const ANALYZE_LIMIT = 5;
export const ANALYZE_WINDOW_MS = 60_000;

export type RateLimitResult = {
  readonly allowed: boolean;
  readonly remaining: number;
  /** Seconds until the window resets, for the Retry-After header. */
  readonly retryAfterSeconds: number;
};

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const existing = windows.get(key);

  if (!existing || existing.resetAt <= now) {
    // Swept only when the map has actually grown, rather than on every new key:
    // a full scan per request is quadratic work during exactly the traffic
    // burst this is supposed to survive.
    if (windows.size >= MAX_KEYS) sweep(now);

    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));

  if (existing.count >= limit) {
    // Not incremented past the limit: a caller that keeps hammering should not
    // be able to push its own reset further away.
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, retryAfterSeconds };
}

/**
 * The first address in x-forwarded-for is the client as far as the platform is
 * concerned. It is spoofable in general, which is why this is a cost guard and
 * not a security control.
 */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first && first.length > 0 ? first : "unknown";
}

/** Tests need a clean slate between cases; nothing in the app calls this. */
export function rateLimitClear(): void {
  windows.clear();
}

function sweep(now: number): void {
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }

  // Everything is still live, so drop the oldest entries rather than grow
  // without bound. Losing a counter lets a caller start a fresh window, which
  // is the safe direction for a cost guard to fail in.
  if (windows.size >= MAX_KEYS) {
    const excess = windows.size - Math.floor(MAX_KEYS / 2);
    let removed = 0;
    for (const key of windows.keys()) {
      if (removed >= excess) break;
      windows.delete(key);
      removed += 1;
    }
  }
}
