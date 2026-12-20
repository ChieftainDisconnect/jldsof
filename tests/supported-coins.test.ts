// free signals: https://194-242-56-10.sslip.io/m/gh
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listSupportedCoins, resolveSupportedCoin } from "@/lib/coins/supported";
import { getDatabase } from "@/lib/db/client";
import { fetchTopCoins } from "@/lib/providers/coin-list";

vi.mock("@/lib/db/client");
vi.mock("@/lib/providers/coin-list");

const FRESH = [
  { id: "bitcoin", symbol: "btc", name: "Bitcoin", marketCapRank: 1 },
  { id: "solana", symbol: "sol", name: "Solana", marketCapRank: 6 },
];

const STORED = [
  { id: "bitcoin", symbol: "btc", name: "Bitcoin", marketCapRank: 1 },
  { id: "cardano", symbol: "ada", name: "Cardano", marketCapRank: 9 },
];

/**
 * The query builder is a fluent chain, so the fake has to answer every link in
 * it. Only the final await matters, which is what `rows` supplies.
 */
function fakeDatabase(rows: unknown[]) {
  const chain = {
    from: () => chain,
    orderBy: () => Promise.resolve(rows),
    values: () => chain,
    onConflictDoUpdate: () => Promise.resolve(undefined),
  };
  return {
    ok: true as const,
    data: { select: () => chain, insert: () => chain } as never,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listSupportedCoins", () => {
  it("refreshes when the stored list is old and keeps the new one", async () => {
    const longAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    vi.mocked(getDatabase).mockReturnValue(
      fakeDatabase(STORED.map((coin) => ({ ...coin, refreshedAt: longAgo }))),
    );
    vi.mocked(fetchTopCoins).mockResolvedValue({ ok: true, data: FRESH });

    const result = await listSupportedCoins();

    expect(vi.mocked(fetchTopCoins)).toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((coin) => coin.id)).toEqual(["bitcoin", "solana"]);
  });

  it("does not refresh a list that is still fresh", async () => {
    vi.mocked(getDatabase).mockReturnValue(
      fakeDatabase(STORED.map((coin) => ({ ...coin, refreshedAt: new Date() }))),
    );

    const result = await listSupportedCoins();

    // One CoinGecko call a day, not one per request.
    expect(vi.mocked(fetchTopCoins)).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it("serves the stale list when the refresh fails", async () => {
    // The whole reason this lives in Postgres. A day-old list answers every
    // question a fresh one would, minus a few rank changes; no list at all
    // refuses every request.
    const longAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    vi.mocked(getDatabase).mockReturnValue(
      fakeDatabase(STORED.map((coin) => ({ ...coin, refreshedAt: longAgo }))),
    );
    vi.mocked(fetchTopCoins).mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "down" },
    });

    const result = await listSupportedCoins();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((coin) => coin.id)).toEqual(["bitcoin", "cardano"]);
  });

  it("reports unavailable only when there is nothing stored and nothing fetched", async () => {
    vi.mocked(getDatabase).mockReturnValue(fakeDatabase([]));
    vi.mocked(fetchTopCoins).mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "down" },
    });

    const result = await listSupportedCoins();

    expect(result.ok).toBe(false);
  });
});

describe("resolveSupportedCoin", () => {
  beforeEach(() => {
    vi.mocked(getDatabase).mockReturnValue(
      fakeDatabase(FRESH.map((coin) => ({ ...coin, refreshedAt: new Date() }))),
    );
  });

  it("resolves a supported coin", async () => {
    const resolution = await resolveSupportedCoin("sol usdt");

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;
    expect(resolution.coin.id).toBe("solana");
  });

  it("tells a two-coin pair apart from an unsupported coin", async () => {
    // "sol btc" names two real coins. Replying that sift does not cover SOL
    // would be false, and would leave the reader with nothing to change.
    const resolution = await resolveSupportedCoin("sol btc");

    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.reason).toBe("non_dollar_quote");
    if (resolution.reason !== "non_dollar_quote") return;
    expect(resolution.base.id).toBe("solana");
    expect(resolution.quote.id).toBe("bitcoin");
  });

  it("does not split a coin out from under itself", async () => {
    // Direct resolution wins, so a name that happens to end in another ticker
    // is never treated as a pair.
    const resolution = await resolveSupportedCoin("bitcoin");

    expect(resolution.ok).toBe(true);
  });

  it("refuses an unsupported one and offers what it does cover", async () => {
    const resolution = await resolveSupportedCoin("dogecoin");

    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.reason).toBe("unsupported");
    if (resolution.reason !== "unsupported") return;
    // A hundred ids is not an answer; the biggest few are.
    expect(resolution.suggestions[0]?.symbol).toBe("btc");
  });
});
