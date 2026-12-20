// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { beforeEach, describe, expect, it, vi } from "vitest";

import { runSentimentStage, type SentimentModels } from "@/lib/pipeline/sentiment-stage";
import type { NewsItem } from "@/lib/providers/news";
import type { ItemSentiment, SentimentModel } from "@/lib/providers/sentiment";
import { err, ok } from "@/lib/result";

vi.mock("@/lib/cache", () => ({
  // The stage caches by headline set, and a hit would mask the second run in
  // every test below.
  cacheRead: () => undefined,
  cacheWrite: () => undefined,
}));

function headline(title: string, index: number): NewsItem {
  return {
    title,
    source: "CoinDesk",
    url: `https://example.test/${index}`,
    publishedAt: "2026-09-01T00:00:00.000Z",
  };
}

const HEADLINES = [
  headline("Solana ETF passes a billion", 1),
  headline("Hawkish Fed comments weigh on crypto", 2),
];

function scoring(name: string, items: readonly ItemSentiment[]): SentimentModel {
  return { name, score: vi.fn(async () => ok({ items })) };
}

function failing(name: string, kind: "timeout" | "bad_response" = "timeout"): SentimentModel {
  return { name, score: vi.fn(async () => err({ kind, message: "no" })) };
}

const POSITIVE_THEN_NEGATIVE: ItemSentiment[] = [
  { positive: 0.9, negative: 0.05, neutral: 0.05 },
  { positive: 0.05, negative: 0.8, neutral: 0.15 },
];

describe("runSentimentStage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses the primary and names it, without touching the fallback", async () => {
    const models: SentimentModels = {
      primary: scoring("ProsusAI/finbert", POSITIVE_THEN_NEGATIVE),
      fallback: failing("groq-fallback"),
    };

    const result = await runSentimentStage(HEADLINES, models);

    expect(result.report.status).toBe("ok");
    expect(result.provider).toBe("ProsusAI/finbert");
    expect(result.report.detail).toContain("ProsusAI/finbert");
    expect(models.fallback.score).not.toHaveBeenCalled();
    expect(result.summary?.headlineCount).toBe(2);
  });

  it("falls back when the primary times out, and still produces a result", async () => {
    /*
     * The defect this replaces: the primary timing out was the end of the
     * stage, so most runs reported "degraded" and no sentiment at all after a
     * thirty-five second wait.
     */
    const models: SentimentModels = {
      primary: failing("ProsusAI/finbert", "timeout"),
      fallback: scoring("groq-fallback", POSITIVE_THEN_NEGATIVE),
    };

    const result = await runSentimentStage(HEADLINES, models);

    expect(result.report.status).toBe("ok");
    expect(result.summary).not.toBeNull();
    expect(result.summary?.headlineCount).toBe(2);
  });

  it("says which classifier served the numbers, and that the primary did not", async () => {
    // The detail panel renders this string, so a reader comparing two analyses
    // can see when one was measured by a different instrument.
    const models: SentimentModels = {
      primary: failing("ProsusAI/finbert", "timeout"),
      fallback: scoring("groq-fallback", POSITIVE_THEN_NEGATIVE),
    };

    const result = await runSentimentStage(HEADLINES, models);

    expect(result.provider).toBe("groq-fallback");
    expect(result.report.detail).toContain("groq-fallback");
    expect(result.report.detail).toContain("ProsusAI/finbert did not answer");
  });

  it("degrades only when both classifiers fail, and names both attempts", async () => {
    const models: SentimentModels = {
      primary: failing("ProsusAI/finbert", "timeout"),
      fallback: failing("groq-fallback", "bad_response"),
    };

    const result = await runSentimentStage(HEADLINES, models);

    expect(result.report.status).toBe("degraded");
    expect(result.summary).toBeNull();
    expect(result.provider).toBeNull();
    expect(result.report.detail).toContain("ProsusAI/finbert: timeout");
    expect(result.report.detail).toContain("groq-fallback: bad_response");
  });

  it("moves on when the primary answers with the wrong number of scores", async () => {
    // A short list means the classifier dropped a headline. Pairing a headline
    // with someone else's score is worse than falling back.
    const models: SentimentModels = {
      primary: scoring("ProsusAI/finbert", [POSITIVE_THEN_NEGATIVE[0]!]),
      fallback: scoring("groq-fallback", POSITIVE_THEN_NEGATIVE),
    };

    const result = await runSentimentStage(HEADLINES, models);

    expect(result.provider).toBe("groq-fallback");
    expect(result.report.status).toBe("ok");
  });

  it("skips rather than degrading when there is nothing to score", async () => {
    const models: SentimentModels = {
      primary: failing("ProsusAI/finbert"),
      fallback: failing("groq-fallback"),
    };

    const result = await runSentimentStage([], models);

    expect(result.report.status).toBe("skipped");
    expect(models.primary.score).not.toHaveBeenCalled();
  });

  it("spends no real time when both classifiers answer promptly", async () => {
    // Guards the ceiling the fix exists for: the stage itself adds nothing, so
    // its duration is whatever the classifiers take, not a fixed wait.
    const models: SentimentModels = {
      primary: failing("ProsusAI/finbert", "timeout"),
      fallback: scoring("groq-fallback", POSITIVE_THEN_NEGATIVE),
    };

    const result = await runSentimentStage(HEADLINES, models);

    expect(result.report.ms).toBeLessThan(1_000);
  });
});
