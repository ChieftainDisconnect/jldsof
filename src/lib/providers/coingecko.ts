// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

import { cacheRead, cacheWrite } from "@/lib/cache";
import { getEnv } from "@/lib/env";
import type { CoinId } from "@/lib/providers/coins";
import { err, ok, type Result } from "@/lib/result";

const API_BASE = "https://api.coingecko.com/api/v3";

/**
 * Short enough that an analysis is never based on a stale price, long enough
 * that clicking Analyze twice is one request. The 7-day series barely moves in
 * a minute, and the current price moves by less than the model can read.
 */
const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
/** `sparkline_in_7d` comes back as one point per hour. */
const HOURS_PER_DAY = 24;

export type MarketDataErrorKind =
  | "timeout"
  | "rate_limited"
  | "unknown_coin"
  | "network"
  | "bad_response"
  | "misconfigured";

export type MarketDataError = {
  readonly kind: MarketDataErrorKind;
  readonly message: string;
};

/**
 * What survives into a stored analysis and down the wire.
 *
 * The hourly series is working data: `computeRecentRange` reads it once, before
 * anything is stored, and nothing downstream touches it. Keeping it on the
 * result put 168 floats in every jsonb row and in every streamed response for
 * no reader at all.
 */
export type StoredMarket = Omit<MarketSnapshot, "hourly">;

export type MarketSnapshot = {
  readonly coinId: CoinId;
  readonly symbol: string;
  readonly name: string;
  readonly priceUsd: number;
  readonly change24hPct: number;
  readonly volume24hUsd: number;
  readonly marketCapUsd: number;
  /** Daily closes for the last week, oldest first. Enough for a prompt line. */
  readonly series7d: readonly number[];
  /**
   * The same week at one point per hour, oldest first: 168 points.
   *
   * This arrives in the response we already make. It used to be thrown away by
   * downsampling to seven daily closes before anything downstream could see it,
   * which is why the model was asked to locate price levels from seven numbers.
   * Reaching for the market_chart endpoint instead would have cost a second
   * request per analysis against a free-tier limit, for hourly points we were
   * already holding: verified against the live API, days=7 there returns the
   * same 168 points at the same one-hour spacing.
   */
  readonly hourly: readonly number[];
  readonly fetchedAt: string;
};

/**
 * Only the fields sift uses. Validating the response means a shape change at
 * CoinGecko shows up here as a typed error rather than as `NaN` in a prompt.
 */
const MarketsEntrySchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  current_price: z.number(),
  price_change_percentage_24h: z.number().nullable(),
  total_volume: z.number(),
  market_cap: z.number(),
  sparkline_in_7d: z.object({ price: z.array(z.number()) }),
});

const MarketsResponseSchema = z.array(MarketsEntrySchema);

export async function fetchMarketSnapshot(
  coinId: CoinId,
): Promise<Result<MarketSnapshot, MarketDataError>> {
  const cacheKey = `market:${coinId}`;
  const hit = cacheRead<MarketSnapshot>(cacheKey);
  if (hit) return ok(hit);

  const url = new URL(`${API_BASE}/coins/markets`);
  url.searchParams.set("vs_currency", "usd");
  url.searchParams.set("ids", coinId);
  url.searchParams.set("sparkline", "true");
  url.searchParams.set("price_change_percentage", "24h");

  // getEnv throws when a variable is missing. Catching it here keeps the
  // promise of this module: nothing under src/lib throws across a boundary.
  let apiKey: string | undefined;
  try {
    apiKey = getEnv().COINGECKO_API_KEY;
  } catch {
    return err({ kind: "misconfigured", message: "Environment is not configured correctly." });
  }

  let response: Response;
  try {
    response = await fetch(url, {
      // Key travels in a header, not the query string, so it stays out of any
      // logged or cached URL.
      headers: apiKey ? { "x-cg-demo-api-key": apiKey } : {},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (cause) {
    if (cause instanceof Error && cause.name === "TimeoutError") {
      return err({ kind: "timeout", message: `CoinGecko did not answer within ${REQUEST_TIMEOUT_MS}ms.` });
    }
    return err({ kind: "network", message: "Could not reach CoinGecko." });
  }

  if (response.status === 429) {
    return err({ kind: "rate_limited", message: "CoinGecko rate limit reached." });
  }

  if (!response.ok) {
    return err({ kind: "bad_response", message: `CoinGecko responded with ${response.status}.` });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return err({ kind: "bad_response", message: "CoinGecko response was not valid JSON." });
  }

  const parsed = MarketsResponseSchema.safeParse(body);
  if (!parsed.success) {
    return err({ kind: "bad_response", message: "CoinGecko response did not match the expected shape." });
  }

  const entry = parsed.data[0];
  if (!entry) {
    // The allowlist should prevent this, so reaching it means an id we trusted
    // has been retired upstream.
    return err({ kind: "unknown_coin", message: `CoinGecko has no market data for "${coinId}".` });
  }

  const snapshot: MarketSnapshot = {
    coinId,
    symbol: entry.symbol.toUpperCase(),
    name: entry.name,
    priceUsd: entry.current_price,
    // Null right after a listing or an outage. Zero reads as "flat", which is
    // the honest reading of "no measured move".
    change24hPct: entry.price_change_percentage_24h ?? 0,
    volume24hUsd: entry.total_volume,
    marketCapUsd: entry.market_cap,
    series7d: toDailySeries(entry.sparkline_in_7d.price),
    hourly: entry.sparkline_in_7d.price,
    fetchedAt: new Date().toISOString(),
  };

  // Only the success is remembered, so an outage is never served as an answer.
  cacheWrite(cacheKey, snapshot, CACHE_TTL_MS);
  return ok(snapshot);
}

/**
 * 168 hourly points are more context than the model needs and cost tokens for
 * no extra signal. Walking back from the newest point keeps the current price
 * as the last element even when the feed returns a partial week.
 */
function toDailySeries(hourly: readonly number[]): number[] {
  const daily: number[] = [];
  for (let i = hourly.length - 1; i >= 0; i -= HOURS_PER_DAY) {
    const point = hourly[i];
    if (point !== undefined) daily.push(point);
  }
  return daily.reverse();
}
