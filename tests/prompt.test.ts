// free signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import {
  buildExtractionPrompt,
  buildSynthesisPrompt,
  EXTRACTION_INSTRUCTIONS,
  SYNTHESIS_INSTRUCTIONS,
} from "@/lib/pipeline/prompt";
import { FENCE_CLOSE, FENCE_OPEN } from "@/lib/security/untrusted";
import type { SentimentSummary } from "@/lib/pipeline/sentiment-summary";
import type { MarketSnapshot } from "@/lib/providers/coingecko";
import type { NewsItem } from "@/lib/providers/news";

const market: MarketSnapshot = {
  coinId: "bitcoin",
  symbol: "BTC",
  name: "Bitcoin",
  priceUsd: 98_450.12,
  change24hPct: -1.4,
  volume24hUsd: 42_000_000_000,
  marketCapUsd: 1_200_000_000_000,
  series7d: [95_000, 96_000, 97_000, 96_500, 97_800, 99_100, 98_450.12],
  hourly: [95_000, 96_000, 97_000, 96_500, 97_800, 99_100, 98_450.12],
  fetchedAt: "2026-08-31T10:00:00.000Z",
};

const headlines: NewsItem[] = [
  {
    title: "Bitcoin ETF sees record inflows",
    source: "CoinDesk",
    url: "https://example.com/a",
    publishedAt: "2026-08-31T09:00:00.000Z",
  },
];

const sentiment: SentimentSummary = {
  score: 0.42,
  label: "positive",
  headlineCount: 9,
  topPositive: headlines[0] ?? null,
  topNegative: null,
};

describe("buildSynthesisPrompt", () => {
  it("puts every market number the model needs into the prompt", () => {
    const prompt = buildSynthesisPrompt({ market, coverage: "coin", bullets: [], headlines: [], sentiment: null, range: null });

    expect(prompt).toContain("Bitcoin (BTC)");
    expect(prompt).toContain("$98,450.12");
    expect(prompt).toContain("-1.40%");
    expect(prompt).toContain("$42B");
    expect(prompt).toContain("$1.2T");
    expect(prompt).toContain("$95,000.00");
    expect(prompt).toContain("2026-08-31T10:00:00.000Z");
  });

  it("prefers extracted bullets over raw headlines", () => {
    const prompt = buildSynthesisPrompt({
      market,
      coverage: "coin",
      bullets: ["An ETF recorded its largest daily inflow."],
      headlines,
      sentiment: null, range: null,
    });

    expect(prompt).toContain("An ETF recorded its largest daily inflow.");
    expect(prompt).not.toContain("Bitcoin ETF sees record inflows");
  });

  it("falls back to raw headlines when extraction produced nothing", () => {
    const prompt = buildSynthesisPrompt({ market, coverage: "coin", bullets: [], headlines, sentiment: null, range: null });
    expect(prompt).toContain("Bitcoin ETF sees record inflows");
  });

  it("states the sentiment when it is known and says so when it is not", () => {
    const withSentiment = buildSynthesisPrompt({ market, coverage: "coin", bullets: [], headlines, sentiment, range: null });
    expect(withSentiment).toContain("positive (0.42");
    expect(withSentiment).toContain("9 headlines");

    const without = buildSynthesisPrompt({ market, coverage: "coin", bullets: [], headlines, sentiment: null, range: null });
    expect(without).toContain("Unavailable for this run");
  });

  it("says plainly when the news is market-wide rather than about the coin", () => {
    // The model must not treat somebody else's headline as evidence about this
    // asset, and the confidence ceiling is stated rather than implied.
    const prompt = buildSynthesisPrompt({
      market,
      coverage: "market",
      bullets: [],
      headlines,
      sentiment: null, range: null,
    });

    expect(prompt).toContain("none of it specifically about Bitcoin");
    expect(prompt).toContain("keep confidence below 60");
  });

  it("says so when there was no news at all", () => {
    const prompt = buildSynthesisPrompt({
      market,
      coverage: "none",
      bullets: [],
      headlines: [],
      sentiment: null, range: null,
    });

    expect(prompt).toContain("No news at all was available");
  });

  it("keeps its rules out of the channel the news travels in", () => {
    /*
     * The separation is the defense, so it is the thing worth asserting. Rules
     * at the end of a prompt sit after the untrusted text and in the same
     * channel as it, where a headline can argue with them.
     */
    const prompt = buildSynthesisPrompt({
      market,
      coverage: "coin",
      bullets: [],
      headlines,
      sentiment: null,
      range: null,
    });

    expect(SYNTHESIS_INSTRUCTIONS).toContain("Do not invent news");
    expect(prompt).not.toContain("Do not invent news");

    // And the headlines are inside a labelled fence, not loose in the prompt.
    expect(prompt).toContain(FENCE_OPEN);
    expect(prompt).toContain(FENCE_CLOSE);
    expect(prompt).toContain("written by third parties");
  });
});

describe("buildExtractionPrompt", () => {
  it("lists the headlines and bans opinions", () => {
    const prompt = buildExtractionPrompt("Bitcoin", headlines);
    expect(prompt).toContain("[CoinDesk] Bitcoin ETF sees record inflows");
    expect(EXTRACTION_INSTRUCTIONS).toContain("No opinions");
  });
});
