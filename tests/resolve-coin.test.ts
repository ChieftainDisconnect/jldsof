// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { isDollarQuote, parseCoinQuery, resolveCoin, type Coin } from "@/lib/coins/resolve";

const COINS: Coin[] = [
  { id: "bitcoin", symbol: "btc", name: "Bitcoin", marketCapRank: 1 },
  { id: "ethereum", symbol: "eth", name: "Ethereum", marketCapRank: 2 },
  { id: "tether", symbol: "usdt", name: "Tether", marketCapRank: 3 },
  { id: "solana", symbol: "sol", name: "Solana", marketCapRank: 6 },
  { id: "bitcoin-cash", symbol: "bch", name: "Bitcoin Cash", marketCapRank: 20 },
  // Two coins sharing a symbol, which the top 100 does contain from time to time.
  { id: "wrapped-bitcoin", symbol: "btc", name: "Wrapped Bitcoin", marketCapRank: 15 },
];

describe("parseCoinQuery", () => {
  it("splits a pair on whitespace, slash, or dash", () => {
    expect(parseCoinQuery("sol usdt")).toEqual({ base: "sol", quote: "usdt" });
    expect(parseCoinQuery("SOL/USDT")).toEqual({ base: "sol", quote: "usdt" });
    expect(parseCoinQuery("sol-usdc")).toEqual({ base: "sol", quote: "usdc" });
  });

  it("leaves a lone token alone, so asking about USDT itself still works", () => {
    expect(parseCoinQuery("usdt")).toEqual({ base: "usdt", quote: null });
  });

  it("keeps a multi-word name together when the tail is not a currency", () => {
    expect(parseCoinQuery("bitcoin cash")).toEqual({ base: "bitcoin cash", quote: null });
  });

  it("survives empty and punctuation-only input", () => {
    expect(parseCoinQuery("")).toEqual({ base: "", quote: null });
    expect(parseCoinQuery("  //  ")).toEqual({ base: "", quote: null });
  });
});

describe("isDollarQuote", () => {
  it("treats the dollar stablecoins and an unstated quote as dollars", () => {
    expect(isDollarQuote(null)).toBe(true);
    expect(isDollarQuote("usdt")).toBe(true);
    expect(isDollarQuote("usd")).toBe(true);
  });

  it("does not treat another asset as a dollar", () => {
    // "sol btc" is a different question, and answering it in USD would be wrong.
    expect(isDollarQuote("btc")).toBe(false);
  });
});

describe("resolveCoin", () => {
  it("resolves a symbol, a name, and an id", () => {
    expect(resolveCoin("sol", COINS)?.id).toBe("solana");
    expect(resolveCoin("Solana", COINS)?.id).toBe("solana");
    expect(resolveCoin("solana", COINS)?.id).toBe("solana");
  });

  it("resolves a pair to its base", () => {
    expect(resolveCoin("sol usdt", COINS)?.id).toBe("solana");
    expect(resolveCoin("ETH/USDC", COINS)?.id).toBe("ethereum");
  });

  it("resolves a pair written without a separator", () => {
    expect(resolveCoin("solusdt", COINS)?.id).toBe("solana");
  });

  it("does not mangle a name that merely ends in a currency", () => {
    // Only believe a split when what remains is a real coin.
    expect(resolveCoin("tether", COINS)?.id).toBe("tether");
    expect(resolveCoin("usdt", COINS)?.id).toBe("tether");
  });

  it("breaks a shared symbol by market cap rank", () => {
    // Someone typing BTC means the one everybody means.
    expect(resolveCoin("btc", COINS)?.id).toBe("bitcoin");
  });

  it("prefers an exact id over a symbol belonging to something else", () => {
    expect(resolveCoin("wrapped-bitcoin", COINS)?.id).toBe("wrapped-bitcoin");
  });

  it("matches a multi-word name however it is punctuated", () => {
    expect(resolveCoin("bitcoin cash", COINS)?.id).toBe("bitcoin-cash");
    expect(resolveCoin("Bitcoin-Cash", COINS)?.id).toBe("bitcoin-cash");
    expect(resolveCoin("bitcoincash", COINS)?.id).toBe("bitcoin-cash");
  });

  it("returns nothing rather than guessing", () => {
    // A wrong coin analysed confidently is worse than an honest refusal.
    expect(resolveCoin("dogecoin", COINS)).toBeUndefined();
    expect(resolveCoin("", COINS)).toBeUndefined();
    expect(resolveCoin("bit", COINS)).toBeUndefined();
  });
});
