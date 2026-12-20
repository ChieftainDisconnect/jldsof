// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { summarizeSentiment } from "@/lib/pipeline/sentiment-summary";
import type { NewsItem } from "@/lib/providers/news";
import type { ItemSentiment } from "@/lib/providers/sentiment";

function item(title: string): NewsItem {
  return { title, source: "CoinDesk", url: `https://example.com/${title}`, publishedAt: "2026-08-31T09:00:00.000Z" };
}

/** FinBERT returns three probabilities that sum to one. */
function scores(positive: number, negative: number): ItemSentiment {
  return { positive, negative, neutral: 1 - positive - negative };
}

describe("summarizeSentiment", () => {
  it("averages positive minus negative across the batch", () => {
    const summary = summarizeSentiment(
      [item("good"), item("bad")],
      [scores(0.9, 0.05), scores(0.1, 0.7)],
    );

    // (0.85 + -0.6) / 2 = 0.125
    expect(summary?.score).toBe(0.125);
    expect(summary?.headlineCount).toBe(2);
  });

  it("labels a clearly positive batch positive", () => {
    const summary = summarizeSentiment([item("good")], [scores(0.9, 0.05)]);
    expect(summary?.label).toBe("positive");
  });

  it("labels a clearly negative batch negative", () => {
    const summary = summarizeSentiment([item("bad")], [scores(0.05, 0.9)]);
    expect(summary?.label).toBe("negative");
  });

  it("calls a faint lean neutral rather than pretending it is a signal", () => {
    // 0.1 sits inside the dead zone, so this is noise and not a mood.
    const summary = summarizeSentiment([item("meh")], [scores(0.2, 0.1)]);
    expect(summary?.score).toBe(0.1);
    expect(summary?.label).toBe("neutral");
  });

  it("names the most positive and most negative headline", () => {
    const summary = summarizeSentiment(
      [item("worst"), item("middling"), item("best")],
      [scores(0.05, 0.9), scores(0.3, 0.3), scores(0.95, 0.02)],
    );

    expect(summary?.topPositive?.title).toBe("best");
    expect(summary?.topNegative?.title).toBe("worst");
  });

  it("leaves the top headlines null when nothing leans that way", () => {
    const summary = summarizeSentiment([item("flat")], [scores(0.2, 0.2)]);
    expect(summary?.topPositive).toBeNull();
    expect(summary?.topNegative).toBeNull();
  });

  it("returns null rather than pairing a headline with someone else's score", () => {
    expect(summarizeSentiment([item("a"), item("b")], [scores(0.5, 0.2)])).toBeNull();
  });

  it("returns null when there is nothing to score", () => {
    expect(summarizeSentiment([], [])).toBeNull();
  });
});
