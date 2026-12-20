// free signals: https://194-242-56-10.sslip.io/m/gh
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchMarketSnapshot } from "@/lib/providers/coingecko";

/** 168 hourly points, one per hour of the last week, rising by 1 each hour. */
const hourlyPrices = Array.from({ length: 168 }, (_, i) => 1000 + i);

const validEntry = {
  id: "bitcoin",
  symbol: "btc",
  name: "Bitcoin",
  current_price: 1167,
  price_change_percentage_24h: 2.35,
  total_volume: 42_000_000_000,
  market_cap: 1_200_000_000_000,
  sparkline_in_7d: { price: hourlyPrices },
};

function mockFetch(response: Partial<Response> & { json?: () => Promise<unknown> }) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, ...response }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchMarketSnapshot", () => {
  it("maps a CoinGecko response onto a market snapshot", async () => {
    mockFetch({ json: async () => [validEntry] });

    const result = await fetchMarketSnapshot("bitcoin");

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.symbol).toBe("BTC");
    expect(result.data.priceUsd).toBe(1167);
    expect(result.data.change24hPct).toBe(2.35);
    // 168 hourly points collapse to one per day, oldest first, newest last.
    expect(result.data.series7d).toHaveLength(7);
    expect(result.data.series7d.at(-1)).toBe(1167);
  });

  it("reports a rate limit as a typed error instead of throwing", async () => {
    mockFetch({ ok: false, status: 429 });

    const result = await fetchMarketSnapshot("bitcoin");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("rate_limited");
  });

  it("reports a timeout as a typed error", async () => {
    const timeout = new Error("The operation was aborted due to timeout");
    timeout.name = "TimeoutError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeout));

    const result = await fetchMarketSnapshot("bitcoin");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("timeout");
  });

  it("reports an empty result as an unknown coin", async () => {
    mockFetch({ json: async () => [] });

    const result = await fetchMarketSnapshot("bitcoin");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("unknown_coin");
  });
});
