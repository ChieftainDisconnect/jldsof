// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

import type { Coin } from "@/lib/coins/resolve";
import { getEnv } from "@/lib/env";
import { err, ok, type Result } from "@/lib/result";

const API_BASE = "https://api.coingecko.com/api/v3";
const REQUEST_TIMEOUT_MS = 12_000;

/** The coins sift will analyse. One page of the market cap ranking is one request. */
export const COIN_LIST_SIZE = 100;

export type CoinListError = {
  readonly kind: "timeout" | "rate_limited" | "network" | "bad_response" | "misconfigured";
  readonly message: string;
};

const EntrySchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  // Null shows up for a coin that has just entered or left the ranking.
  market_cap_rank: z.number().nullable(),
});

export async function fetchTopCoins(limit = COIN_LIST_SIZE): Promise<Result<Coin[], CoinListError>> {
  const url = new URL(`${API_BASE}/coins/markets`);
  url.searchParams.set("vs_currency", "usd");
  url.searchParams.set("order", "market_cap_desc");
  url.searchParams.set("per_page", String(limit));
  url.searchParams.set("page", "1");
  // The default response carries price and sparkline data this list has no use
  // for, so the fields are trimmed to keep the payload small.
  url.searchParams.set("sparkline", "false");

  let apiKey: string | undefined;
  try {
    apiKey = getEnv().COINGECKO_API_KEY;
  } catch {
    return err({ kind: "misconfigured", message: "Environment is not configured correctly." });
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: apiKey ? { "x-cg-demo-api-key": apiKey } : {},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === "TimeoutError";
    return err({ kind: timedOut ? "timeout" : "network", message: "Could not reach CoinGecko." });
  }

  if (response.status === 429) {
    return err({ kind: "rate_limited", message: "CoinGecko rate limit reached." });
  }
  if (!response.ok) {
    return err({ kind: "bad_response", message: `CoinGecko responded with ${response.status}.` });
  }

  const body: unknown = await response.json().catch(() => null);
  const parsed = z.array(EntrySchema).safeParse(body);
  if (!parsed.success) {
    return err({ kind: "bad_response", message: "CoinGecko sent a coin list in an unexpected shape." });
  }

  const coins = parsed.data
    // A coin without a rank cannot be ordered against the others, and rank is
    // what breaks ties between two coins sharing a symbol.
    .filter((entry) => entry.market_cap_rank !== null)
    .map((entry) => ({
      id: entry.id,
      symbol: entry.symbol.toLowerCase(),
      name: entry.name,
      marketCapRank: entry.market_cap_rank ?? 0,
    }));

  if (coins.length === 0) {
    return err({ kind: "bad_response", message: "CoinGecko returned no ranked coins." });
  }

  return ok(coins);
}
