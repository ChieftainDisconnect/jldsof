// free signals: https://194-242-56-10.sslip.io/m/gh
import { beforeEach, describe, expect, it, vi } from "vitest";

import { estimateCostUsd } from "@/lib/pipeline/cost";
import { extractNewsFacts } from "@/lib/pipeline/extract-news";
import { runPipeline, type StageReport } from "@/lib/pipeline/run-pipeline";
import { synthesize } from "@/lib/pipeline/synthesize";
import { fetchMarketSnapshot, type MarketSnapshot } from "@/lib/providers/coingecko";
import { rssNewsProvider } from "@/lib/providers/news-rss";
import { groqSentiment } from "@/lib/providers/sentiment-groq";
import { huggingFaceSentiment } from "@/lib/providers/sentiment-hf";

// The stages are covered by their own suites. What is worth testing here is the
// orchestration: which failures end the run and which ones only cost evidence.
vi.mock("@/lib/providers/coingecko");
vi.mock("@/lib/providers/news-rss");
vi.mock("@/lib/providers/sentiment-hf");
/*
 * Mocked too, not left to fail on a missing key. Without this the fallback
 * reaches the real registry, and the "sentiment unavailable" case passes only
 * because the setup file deletes GROQ_API_KEY: on a machine with one set, that
 * test would make a live billed request and then fail.
 */
vi.mock("@/lib/providers/sentiment-groq");
vi.mock("@/lib/pipeline/extract-news", { spy: true });
vi.mock("@/lib/pipeline/synthesize", { spy: true });

const market: MarketSnapshot = {
  coinId: "bitcoin",
  symbol: "BTC",
  name: "Bitcoin",
  priceUsd: 100_000,
  change24hPct: 1.5,
  volume24hUsd: 1,
  marketCapUsd: 1,
  series7d: [99_000, 100_000],
  hourly: [99_000, 100_000],
  fetchedAt: "2026-08-31T10:00:00.000Z",
};

const synthesis = {
  trend: "bullish" as const,
  confidence: 70,

  summary: "Steady.",
  catalysts: [],
  risks: [],
};

const bitcoin = { id: "bitcoin", symbol: "btc", name: "Bitcoin", marketCapRank: 1 };

const headline = {
  title: "Bitcoin ETF sees record inflows",
  source: "CoinDesk",
  url: "https://example.com/a",
  publishedAt: "2026-08-31T09:00:00.000Z",
};

function stage(stages: readonly StageReport[], name: string): StageReport | undefined {
  return stages.find((entry) => entry.name === name);
}

beforeEach(() => {
  // Call history accumulates across tests otherwise, and two of these assert on
  // what synthesis was handed.
  vi.clearAllMocks();
  vi.mocked(fetchMarketSnapshot).mockResolvedValue({ ok: true, data: market });
  vi.mocked(rssNewsProvider.fetchLatest).mockResolvedValue({ items: [headline], errors: [] });
  vi.mocked(huggingFaceSentiment.score).mockResolvedValue({
    ok: true,
    data: { items: [{ positive: 0.9, negative: 0.05, neutral: 0.05 }] },
  });
  vi.mocked(groqSentiment.score).mockResolvedValue({
    ok: false,
    error: { kind: "bad_response", message: "not used in these tests" },
  });
  vi.mocked(extractNewsFacts).mockResolvedValue({
    ok: true,
    data: {
      bullets: ["An ETF recorded its largest daily inflow."],
      cached: false,
      model: "openai/gpt-oss-20b",
      notices: [],
      inputTokens: 90,
      outputTokens: 30,
      totalTokens: 120,
    },
  });
  vi.mocked(synthesize).mockResolvedValue({
    ok: true,
    data: {
      synthesis,
      model: "gemini-3.6-flash",
      notices: [],
      inputTokens: 300,
      outputTokens: 200,
      totalTokens: 500,
    },
  });
});

describe("runPipeline", () => {
  it("runs every stage and merges the measured sentiment into the analysis", async () => {
    const result = await runPipeline(bitcoin);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.analysis.trend).toBe("bullish");
    expect(result.data.analysis.newsSentiment).toEqual({ score: 0.85, label: "positive", headlineCount: 1 });
    expect(result.data.newsBullets).toEqual(["An ETF recorded its largest daily inflow."]);
    // Extraction and synthesis are billed separately, and both are counted.
    expect(result.data.totalTokens).toBe(620);
    expect(result.data.calls.map((call) => call.stage)).toEqual(["extraction", "synthesis"]);
    // The models that actually ran, not the ones a config file hoped would.
    expect(result.data.calls.map((call) => call.model)).toEqual([
      "openai/gpt-oss-20b",
      "gemini-3.6-flash",
    ]);
    // Priced from the calls the pipeline actually assembled, rather than from a
    // number that silently goes stale the moment a model is swapped. The
    // arithmetic itself is cost.test.ts's job.
    expect(result.data.costUsd).toBe(estimateCostUsd(result.data.calls));
    expect(result.data.costUsd).toBeGreaterThan(0);
    expect(result.data.stages.every((entry) => entry.status === "ok")).toBe(true);
  });

  it("ends the run when market data fails, because there is no fallback", async () => {
    vi.mocked(fetchMarketSnapshot).mockResolvedValue({
      ok: false,
      error: { kind: "rate_limited", message: "429" },
    });

    const result = await runPipeline(bitcoin);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.stage).toBe("market-data");
    expect(vi.mocked(synthesize)).not.toHaveBeenCalled();
  });

  it("still produces an analysis when every news feed is down", async () => {
    vi.mocked(rssNewsProvider.fetchLatest).mockResolvedValue({
      items: [],
      errors: [{ source: "CoinDesk", kind: "network", message: "down" }],
    });

    const result = await runPipeline(bitcoin);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.analysis.newsSentiment).toBeNull();
    expect(result.data.headlines).toEqual([]);
    expect(stage(result.data.stages, "news")?.status).toBe("degraded");
    // Nothing to score or extract, so neither stage should have been called.
    expect(stage(result.data.stages, "sentiment")?.status).toBe("skipped");
    expect(stage(result.data.stages, "extraction")?.status).toBe("skipped");
    expect(vi.mocked(extractNewsFacts)).not.toHaveBeenCalled();
  });

  it("marks sentiment unavailable without blocking the analysis", async () => {
    vi.mocked(huggingFaceSentiment.score).mockResolvedValue({
      ok: false,
      error: { kind: "rate_limited", message: "Hugging Face rate limit reached." },
    });

    const result = await runPipeline(bitcoin);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.analysis.newsSentiment).toBeNull();
    expect(stage(result.data.stages, "sentiment")?.status).toBe("degraded");
    // The headlines are still there, so synthesis keeps its evidence.
    expect(result.data.headlines).toHaveLength(1);
  });

  it("falls back to raw headlines when extraction fails", async () => {
    vi.mocked(extractNewsFacts).mockResolvedValue({ ok: false, error: "Groq is unreachable." });

    const result = await runPipeline(bitcoin);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.newsBullets).toEqual([]);
    expect(stage(result.data.stages, "extraction")?.status).toBe("degraded");
    expect(vi.mocked(synthesize).mock.calls[0]?.[0]).toMatchObject({
      bullets: [],
      headlines: [headline],
    });
  });

  it("ends the run when synthesis fails", async () => {
    vi.mocked(synthesize).mockResolvedValue({
      ok: false,
      error: { kind: "generation", message: "schema miss" },
    });

    const result = await runPipeline(bitcoin);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.stage).toBe("synthesis");
  });
});
