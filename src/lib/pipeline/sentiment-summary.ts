// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import type { SentimentLabel } from "@/lib/pipeline/analysis-schema";
import type { NewsItem } from "@/lib/providers/news";
import type { ItemSentiment } from "@/lib/providers/sentiment";

/**
 * Below this the average is noise, not a mood. Without a dead zone almost every
 * batch comes out faintly positive, because headlines are written to sell.
 */
const LABEL_THRESHOLD = 0.15;

export type SentimentSummary = {
  /** Mean of (positive - negative) across the batch, so -1 to 1. */
  readonly score: number;
  readonly label: SentimentLabel;
  readonly headlineCount: number;
  readonly topPositive: NewsItem | null;
  readonly topNegative: NewsItem | null;
};

export function summarizeSentiment(
  items: readonly NewsItem[],
  scores: readonly ItemSentiment[],
): SentimentSummary | null {
  // A mismatch means the model dropped or reordered inputs, and pairing a
  // headline with someone else's score is worse than reporting nothing.
  if (items.length === 0 || items.length !== scores.length) return null;

  const signed = scores.map((score) => score.positive - score.negative);
  const mean = signed.reduce((total, value) => total + value, 0) / signed.length;
  const score = round(mean);

  let bestIndex = 0;
  let worstIndex = 0;
  signed.forEach((value, index) => {
    if (value > (signed[bestIndex] ?? 0)) bestIndex = index;
    if (value < (signed[worstIndex] ?? 0)) worstIndex = index;
  });

  return {
    score,
    label: toLabel(score),
    headlineCount: items.length,
    topPositive: (signed[bestIndex] ?? 0) > 0 ? (items[bestIndex] ?? null) : null,
    topNegative: (signed[worstIndex] ?? 0) < 0 ? (items[worstIndex] ?? null) : null,
  };
}

function toLabel(score: number): SentimentLabel {
  if (score > LABEL_THRESHOLD) return "positive";
  if (score < -LABEL_THRESHOLD) return "negative";
  return "neutral";
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
