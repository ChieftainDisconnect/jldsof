// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { exportFilename, toMarkdown } from "@/components/chat/export";
import type { ChatMessage } from "@/components/chat/types";

const NOW = new Date("2026-09-01T12:00:00.000Z");

const analysis: ChatMessage = {
  id: "a1",
  role: "assistant",
  kind: "analysis",
  body: "Here is Solana: bullish, confidence 72.",
  analysisId: "stored-1",
  createdAt: "2026-09-01T10:00:00.000Z",
  verdict: null,
  result: {
    market: {
      coinId: "solana",
      symbol: "SOL",
      name: "Solana",
      priceUsd: 103.5,
      change24hPct: 1.25,
      volume24hUsd: 1,
      marketCapUsd: 1,
      series7d: [100],
      fetchedAt: NOW.toISOString(),
    },
    analysis: {
      trend: "bullish",
      confidence: 72,
      recentRange: { windowHours: 168, low: 98, high: 112, zones: [{ low: 100, high: 104, hours: 61 }] },
      summary: "Volume is steady.",
      catalysts: ["An ETF passed a billion."],
      risks: ["A close below support would invalidate this."],
      newsSentiment: { score: 0.42, label: "positive", headlineCount: 5 },
    },
    headlines: [
      { title: "Solana ETF passes a billion", source: "CoinDesk", url: "https://e.test/a", publishedAt: "x" },
    ],
    newsCoverage: "coin",
    newsBullets: [],
    sentiment: null,
    calls: [],
    notices: [],
    totalTokens: 100,
    costUsd: 0.004,
    stages: [],
    durationMs: 1,
  },
};

const question: ChatMessage = {
  id: "u1",
  role: "user",
  kind: "text",
  body: "sol usdt",
  analysisId: null,
  result: null,
  createdAt: "2026-09-01T09:59:00.000Z",
  verdict: null,
};

describe("toMarkdown", () => {
  it("carries the evidence, not just the sentence", () => {
    // The reason to keep an analysis is the numbers it rested on.
    const md = toMarkdown("Solana analysis", [question, analysis], NOW);

    expect(md).toContain("# Solana analysis");
    expect(md).toContain("sol usdt");
    expect(md).toContain("Call: bullish, confidence 72");
    expect(md).toContain("Price when called: $103.50 (+1.25% over 24h)");
    expect(md).toContain("Traded between $98.00 and $112.00 over 168 hours");
    expect(md).toContain("An ETF passed a billion.");
    expect(md).toContain("[Solana ETF passes a billion](https://e.test/a)");
  });

  it("records when the call will be checked", () => {
    expect(toMarkdown("t", [analysis], NOW)).toContain("Self-check due 4 Sept 2026");
  });

  it("records the verdict once there is one", () => {
    const scored: ChatMessage = {
      ...analysis,
      verdict: { directionCorrect: false, priceChangePct: -3.2 },
    };

    expect(toMarkdown("t", [scored], NOW)).toContain("Scored wrong: price fell 3.20%");
  });

  it("says plainly when a call was never stored", () => {
    const unsaved: ChatMessage = { ...analysis, analysisId: null };
    expect(toMarkdown("t", [unsaved], NOW)).toContain("never be scored");
  });

  it("keeps the disclaimer on the way out", () => {
    expect(toMarkdown("t", [analysis], NOW)).toContain("not financial advice");
  });

  it("survives a thread with nothing in it", () => {
    expect(toMarkdown("Empty", [], NOW)).toContain("# Empty");
  });
});

describe("exportFilename", () => {
  it("builds a safe, dated filename", () => {
    expect(exportFilename("Solana analysis", NOW)).toBe("sift-solana-analysis-2026-09-01.md");
  });

  it("falls back when a title has nothing usable in it", () => {
    expect(exportFilename("!!!", NOW)).toBe("sift-conversation-2026-09-01.md");
  });
});
