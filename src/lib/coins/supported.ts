import { asc, sql } from "drizzle-orm";

import { cacheRead, cacheWrite } from "@/lib/cache";
import type { Coin } from "@/lib/coins/resolve";
import { resolveCoin } from "@/lib/coins/resolve";
import { getDatabase } from "@/lib/db/client";
import { supportedCoins } from "@/lib/db/schema";
import { fetchTopCoins } from "@/lib/providers/coin-list";
import { err, ok, type Result } from "@/lib/result";

/**
 * Which coins sift will analyse, and the guard that stops the analyse endpoint
 * being an open proxy for arbitrary CoinGecko queries.
 *
 * The list lives in Postgres rather than only in memory because it is load
 * bearing: a cold start while CoinGecko is unreachable would leave an in-memory
 * cache empty and every request refused. A stored list a day old is a far better
 * answer than no list at all.
 */

/** Refreshed daily. The top 100 by market cap does not reshuffle faster than that. */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

/** Short memory cache in front of the table, so one request is one read. */
const MEMORY_TTL_MS = 60_000;
const MEMORY_KEY = "coins:supported";

export type SupportedCoinsError = {
  readonly kind: "unavailable";
  readonly message: string;
};

export type CoinResolution =
  | { readonly ok: true; readonly coin: Coin }
  /**
   * Both halves are real coins but the quote is not a dollar, as in "sol btc".
   * Kept apart from `unsupported` because telling somebody sift does not cover
   * SOL would be false, and they would have no idea what to change.
   */
  | { readonly ok: false; readonly reason: "non_dollar_quote"; readonly base: Coin; readonly quote: Coin }
  | { readonly ok: false; readonly reason: "unsupported"; readonly suggestions: readonly Coin[] }
  | { readonly ok: false; readonly reason: "unavailable" };

export async function listSupportedCoins(): Promise<Result<Coin[], SupportedCoinsError>> {
  const cached = cacheRead<Coin[]>(MEMORY_KEY);
  if (cached) return ok(cached);

  const stored = await readStored();

  if (stored.length > 0 && !isStale(stored)) {
    cacheWrite(MEMORY_KEY, stored.coins, MEMORY_TTL_MS);
    return ok(stored.coins);
  }

  const fetched = await fetchTopCoins();
  if (fetched.ok) {
    await writeStored(fetched.data);
    cacheWrite(MEMORY_KEY, fetched.data, MEMORY_TTL_MS);
    return ok(fetched.data);
  }

  // The refresh failed. A stale list still answers every question a fresh one
  // would, minus a few rank changes, so it is served rather than discarded.
  if (stored.length > 0) {
    console.error(`[sift] coin list refresh failed (${fetched.error.kind}), serving the stored list.`);
    cacheWrite(MEMORY_KEY, stored.coins, MEMORY_TTL_MS);
    return ok(stored.coins);
  }

  return err({
    kind: "unavailable",
    message: "The supported coin list is not available right now.",
  });
}

/**
 * Resolves what somebody typed, or explains itself.
 *
 * The suggestions on a miss are the largest coins by market cap: a reader who
 * asked for something unsupported wants to know what the tool does cover, and a
 * list of a hundred ids is not an answer.
 */
export async function resolveSupportedCoin(query: string): Promise<CoinResolution> {
  const coins = await listSupportedCoins();
  if (!coins.ok) return { ok: false, reason: "unavailable" };

  const coin = resolveCoin(query, coins.data);
  if (coin) return { ok: true, coin };

  const pair = asCoinPair(query, coins.data);
  if (pair) return { ok: false, reason: "non_dollar_quote", base: pair.base, quote: pair.quote };

  const suggestions = [...coins.data].sort((a, b) => a.marketCapRank - b.marketCapRank).slice(0, 8);
  return { ok: false, reason: "unsupported", suggestions };
}

/**
 * A query where both halves name a coin, such as "sol btc".
 *
 * Only consulted after direct resolution has failed, so an asset whose own name
 * ends in another ticker is never split out from under itself.
 */
function asCoinPair(query: string, coins: readonly Coin[]): { base: Coin; quote: Coin } | undefined {
  const tokens = query.trim().toLowerCase().split(/[\s/\-_,]+/).filter(Boolean);
  if (tokens.length < 2) return undefined;

  const quote = resolveCoin(tokens.at(-1) ?? "", coins);
  if (!quote) return undefined;

  const base = resolveCoin(tokens.slice(0, -1).join(" "), coins);
  if (!base || base.id === quote.id) return undefined;

  return { base, quote };
}

/** For a coin id already stored on a past analysis, which may have left the list since. */
export async function findSupportedCoin(id: string): Promise<Coin | undefined> {
  const coins = await listSupportedCoins();
  return coins.ok ? coins.data.find((coin) => coin.id === id) : undefined;
}

type Stored = { readonly coins: Coin[]; readonly refreshedAt: Date | null; readonly length: number };

function isStale(stored: Stored): boolean {
  if (!stored.refreshedAt) return true;
  return Date.now() - stored.refreshedAt.getTime() > REFRESH_AFTER_MS;
}

async function readStored(): Promise<Stored> {
  const database = getDatabase();
  if (!database.ok) return { coins: [], refreshedAt: null, length: 0 };

  try {
    const rows = await database.data
      .select({
        id: supportedCoins.id,
        symbol: supportedCoins.symbol,
        name: supportedCoins.name,
        marketCapRank: supportedCoins.marketCapRank,
        refreshedAt: supportedCoins.refreshedAt,
      })
      .from(supportedCoins)
      .orderBy(asc(supportedCoins.marketCapRank));

    const refreshedAt = rows
      .map((row) => row.refreshedAt)
      .sort((a, b) => b.getTime() - a.getTime())[0];

    return {
      coins: rows.map((row) => ({
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        marketCapRank: row.marketCapRank,
      })),
      refreshedAt: refreshedAt ?? null,
      length: rows.length,
    };
  } catch (cause) {
    console.error(`[sift] could not read the coin list: ${describe(cause)}`);
    return { coins: [], refreshedAt: null, length: 0 };
  }
}

/**
 * Upsert rather than delete-then-insert: a coin that drops out of the top 100
 * keeps its row, so an analysis stored months ago can still be labelled with a
 * symbol instead of a raw id.
 */
async function writeStored(coins: readonly Coin[]): Promise<void> {
  const database = getDatabase();
  if (!database.ok) return;

  try {
    await database.data
      .insert(supportedCoins)
      .values(coins.map((coin) => ({ ...coin, refreshedAt: new Date() })))
      .onConflictDoUpdate({
        target: supportedCoins.id,
        set: {
          symbol: sql`excluded.symbol`,
          name: sql`excluded.name`,
          marketCapRank: sql`excluded.market_cap_rank`,
          refreshedAt: sql`excluded.refreshed_at`,
        },
      });
  } catch (cause) {
    // A list that could not be stored is still usable for this request.
    console.error(`[sift] could not store the coin list: ${describe(cause)}`);
  }
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : "unknown database failure";
}
