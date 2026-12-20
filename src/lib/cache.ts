/**
 * A time-to-live cache, in memory, for the data-fetch boundary.
 *
 * ponytail: one Map in the process. On Vercel that means per instance, so two
 * concurrent instances keep two copies and a cold start starts empty. That is
 * the right trade at this size: the point is to stop one person clicking
 * Analyze four times from paying for four identical news fetches and four
 * extraction calls, and a per-instance map does that for nothing. Move it to a
 * Neon table or Redis only when the hit rate across instances actually matters.
 *
 * Only successful values are ever written, by construction: callers pass the
 * payload they want remembered, so an outage cannot be cached as an answer.
 */

type Entry = { readonly value: unknown; readonly expiresAt: number };

/** Small on purpose: the keys are a handful of coins plus one entry per headline batch. */
const MAX_ENTRIES = 200;

const store = new Map<string, Entry>();

export function cacheRead<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;

  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }

  return entry.value as T;
}

export function cacheWrite<T>(key: string, value: T, ttlMs: number): void {
  if (ttlMs <= 0) return;

  pruneExpired();

  // Map keeps insertion order, and re-setting an existing key does not refresh
  // it. Deleting first makes a rewrite count as a fresh entry, so eviction drops
  // the coldest key rather than the one that was just refreshed.
  store.delete(key);

  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next();
    if (!oldest.done) store.delete(oldest.value);
  }

  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

/** Tests need a clean slate between cases; nothing in the app calls this. */
export function cacheClear(): void {
  store.clear();
}

export function cacheSize(): number {
  pruneExpired();
  return store.size;
}

function pruneExpired(): void {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (entry.expiresAt <= now) store.delete(key);
  }
}
