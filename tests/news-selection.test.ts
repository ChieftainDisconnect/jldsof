import { describe, expect, it } from "vitest";

import { dedupe, isRelevant, normalizeTitle, selectNews } from "@/lib/pipeline/news-selection";
import type { Coin } from "@/lib/coins/resolve";
import type { NewsItem } from "@/lib/providers/news";

const bitcoin: Coin = { id: "bitcoin", symbol: "btc", name: "Bitcoin", marketCapRank: 1 };
const ethereum: Coin = { id: "ethereum", symbol: "eth", name: "Ethereum", marketCapRank: 2 };
const solana: Coin = { id: "solana", symbol: "sol", name: "Solana", marketCapRank: 6 };
const bitcoinCash: Coin = { id: "bitcoin-cash", symbol: "bch", name: "Bitcoin Cash", marketCapRank: 20 };
const harmony: Coin = { id: "harmony", symbol: "one", name: "Harmony", marketCapRank: 90 };

function item(title: string, publishedAt: string, source = "CoinDesk"): NewsItem {
  return { title, source, url: `https://example.com/${encodeURIComponent(title)}`, publishedAt };
}

describe("normalizeTitle", () => {
  it("strips case and punctuation so near-identical headlines compare equal", () => {
    expect(normalizeTitle("Bitcoin's ETF Inflows!")).toBe("bitcoin s etf inflows");
    expect(normalizeTitle("  Multiple   spaces  ")).toBe("multiple spaces");
  });

  it("removes accents instead of splitting the word around them", () => {
    // Turning the combining mark into a space would give "zu rich" and stop the
    // accented and unaccented spellings from matching at all.
    expect(normalizeTitle("Zürich")).toBe("zurich");
    expect(normalizeTitle("Zurich")).toBe("zurich");
  });
});

describe("isRelevant", () => {
  it("matches the coin name or its ticker", () => {
    expect(isRelevant("Bitcoin ETF sees record inflows", bitcoin)).toBe(true);
    expect(isRelevant("BTC breaks above resistance", bitcoin)).toBe(true);
  });

  it("ignores headlines about other assets", () => {
    expect(isRelevant("Solana network sees record activity", bitcoin)).toBe(false);
  });

  it("matches a ticker written with a dollar sign or a possessive", () => {
    // These already worked, and the regression test exists so a later change to
    // normalisation cannot quietly take them away.
    expect(isRelevant("$SOL breaks out", solana)).toBe(true);
    expect(isRelevant("Solana's TVL hits a high", solana)).toBe(true);
    expect(isRelevant("Solana-based protocol launches", solana)).toBe(true);
  });

  it("matches a coin whose name is more than one word", () => {
    // Comparing single tokens meant "Bitcoin Cash" could never match its own
    // name, leaving the coin to rely on its ticker alone.
    expect(isRelevant("Bitcoin Cash upgrade ships today", bitcoinCash)).toBe(true);
    expect(isRelevant("bitcoin-cash upgrade ships today", bitcoinCash)).toBe(true);
  });

  it("does not treat an everyday word as a ticker", () => {
    // Harmony's symbol is ONE. A lower-case token match made every headline
    // containing the word "one" a Harmony story.
    expect(isRelevant("Only one thing matters for ETF flows", harmony)).toBe(false);
    expect(isRelevant("ONE rallies after the upgrade", harmony)).toBe(true);
    expect(isRelevant("Harmony rallies after the upgrade", harmony)).toBe(true);
  });

  it("ignores a shouted headline for ticker purposes", () => {
    // Nothing in an all-capitals headline distinguishes a ticker from a word,
    // so only the name counts there.
    expect(isRelevant("ONLY ONE THING MATTERS FOR ETF FLOWS", harmony)).toBe(false);
    expect(isRelevant("HARMONY RALLIES AFTER THE UPGRADE", harmony)).toBe(true);
  });

  it("does not match a ticker hidden inside another word", () => {
    // "eth" appears inside "something" and inside "Ethiopia".
    expect(isRelevant("Something happened in Ethiopia today", ethereum)).toBe(false);
    expect(isRelevant("ETH gas fees fall", ethereum)).toBe(true);
  });
});

describe("dedupe", () => {
  it("collapses the same story syndicated with slightly different wording", () => {
    const items = [
      item("Bitcoin ETF sees record inflows this week", "2026-08-31T09:00:00.000Z", "CoinDesk"),
      item("Bitcoin ETF sees record inflows this week", "2026-08-31T08:00:00.000Z", "The Block"),
    ];

    expect(dedupe(items)).toHaveLength(1);
  });

  it("treats an accented and unaccented spelling as the same story", () => {
    const items = [
      item("Crypto firm opens Zürich office", "2026-08-31T09:00:00.000Z", "CoinDesk"),
      item("Crypto firm opens Zurich office", "2026-08-31T08:00:00.000Z", "The Block"),
    ];

    expect(dedupe(items)).toHaveLength(1);
  });

  it("keeps genuinely different stories", () => {
    const items = [
      item("Bitcoin ETF sees record inflows", "2026-08-31T09:00:00.000Z"),
      item("Solana validators approve a fee change", "2026-08-31T08:00:00.000Z"),
    ];

    expect(dedupe(items)).toHaveLength(2);
  });

  it("keeps the first copy it is given", () => {
    const items = [
      item("Bitcoin ETF sees record inflows", "2026-08-31T09:00:00.000Z", "CoinDesk"),
      item("Bitcoin ETF sees record inflows", "2026-08-31T08:00:00.000Z", "The Block"),
    ];

    expect(dedupe(items)[0]?.source).toBe("CoinDesk");
  });
});

describe("selectNews", () => {
  it("filters, orders newest first, and caps the list", () => {
    const items = [
      item("Bitcoin dips below support", "2026-08-29T09:00:00.000Z"),
      item("Solana network upgrade lands", "2026-08-31T09:00:00.000Z"),
      item("Bitcoin ETF sees record inflows", "2026-08-30T09:00:00.000Z"),
      item("BTC miners report higher revenue", "2026-08-31T10:00:00.000Z"),
    ];

    const selected = selectNews(items, bitcoin, 2).items;

    expect(selected).toHaveLength(2);
    expect(selected[0]?.title).toBe("BTC miners report higher revenue");
    expect(selected[1]?.title).toBe("Bitcoin ETF sees record inflows");
  });

  it("keeps the newest copy of a duplicate, because sorting happens before dedupe", () => {
    const items = [
      item("Bitcoin ETF sees record inflows", "2026-08-30T09:00:00.000Z", "The Block"),
      item("Bitcoin ETF sees record inflows", "2026-08-31T09:00:00.000Z", "CoinDesk"),
    ];

    const selected = selectNews(items, bitcoin, 15).items;

    expect(selected).toHaveLength(1);
    expect(selected[0]?.source).toBe("CoinDesk");
  });

  it("falls back to market-wide news when nothing mentions the coin", () => {
    // Coin number seventy-eight often has no story on a given day. That is an
    // ordinary state, and the caller is told which kind of evidence it got.
    const items = [item("Solana network upgrade lands", "2026-08-31T09:00:00.000Z")];

    const selection = selectNews(items, bitcoin, 15);

    expect(selection.coverage).toBe("market");
    expect(selection.items).toHaveLength(1);
  });

  it("reports coin coverage when headlines name the coin", () => {
    const items = [item("Bitcoin ETF sees record inflows", "2026-08-31T09:00:00.000Z")];
    expect(selectNews(items, bitcoin, 15).coverage).toBe("coin");
  });

  it("reports no coverage when there is nothing at all", () => {
    expect(selectNews([], bitcoin, 15)).toEqual({ items: [], coverage: "none" });
  });
});
