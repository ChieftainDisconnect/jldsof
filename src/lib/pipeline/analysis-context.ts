// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import type { NewsCoverage } from "@/lib/pipeline/news-selection";
import type { SentimentSummary } from "@/lib/pipeline/sentiment-summary";
import type { StoredMarket } from "@/lib/providers/coingecko";
import type { NewsItem } from "@/lib/providers/news";

/**
 * What a stored analysis needs in order to be drawn again later.
 *
 * The verdict itself, the stage trace and the model calls already have their own
 * columns. This is the evidence that produced them: the prices, the headlines,
 * and how much of that news was actually about the coin.
 */
export type AnalysisContext = {
  readonly market: StoredMarket;
  readonly headlines: readonly NewsItem[];
  readonly newsCoverage: NewsCoverage;
  readonly newsBullets: readonly string[];
  readonly sentiment: SentimentSummary | null;
  readonly durationMs: number;
};
