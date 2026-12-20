// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

export const TRENDS = ["bullish", "bearish", "neutral"] as const;
export const SENTIMENT_LABELS = ["positive", "negative", "neutral"] as const;

export type SentimentLabel = (typeof SENTIMENT_LABELS)[number];

/**
 * Sentiment is measured by FinBERT and aggregated by a pure function, so the
 * numbers are already known before synthesis runs. It is kept out of the
 * generation schema and merged in afterwards: asking the model to copy a score
 * we handed it costs tokens and invites it to "improve" the figure.
 */
export const NewsSentimentSchema = z.object({
  score: z.number().min(-1).max(1),
  label: z.enum(SENTIMENT_LABELS),
  headlineCount: z.number().int().min(0),
});

/**
 * Where the price has been, measured from the hourly series by a pure function.
 *
 * Computed and merged in afterwards for the same reason sentiment is: a number
 * the model is handed and asked to repeat costs tokens and invites it to round
 * the figure into something tidier. The previous version of this asked the
 * model to generate support and resistance prices, and from seven weekly points
 * it produced levels sitting on top of the current price.
 */
export const PriceZoneSchema = z.object({
  low: z.number(),
  high: z.number(),
  hours: z.number().int().min(0),
});

export const RecentRangeSchema = z.object({
  windowHours: z.number().int().min(0),
  low: z.number(),
  high: z.number(),
  zones: z.array(PriceZoneSchema).max(3),
});

/** What the model actually generates. */
export const SynthesisSchema = z.object({
  trend: z.enum(TRENDS).describe("Directional view for roughly the next three days."),
  confidence: z
    .number()
    .int()
    .min(0)
    .max(100)
    .describe("How clearly the evidence supports the trend, from 0 to 100."),
  summary: z.string().describe("Two to four sentences explaining the call."),
  catalysts: z
    .array(z.string())
    .max(3)
    .describe("Up to three concrete events from the news that could move the price, one sentence each."),
  risks: z
    .array(z.string())
    .max(3)
    .describe("Up to three risks that would invalidate the call, one sentence each."),
});

/**
 * The contract between the pipeline and everything downstream. Phase 3 scores
 * stored analyses against real price moves, which only works because `trend`
 * and `confidence` are machine-readable from the start.
 */
export const AnalysisSchema = SynthesisSchema.extend({
  /** Null when there was no news to score, or when the sentiment model was unavailable. */
  newsSentiment: NewsSentimentSchema.nullable(),
  /**
   * Absent on rows written before this existed, and null on any run with too
   * little price history to describe. `nullish` rather than `nullable` because
   * an older row has no such key at all, and the comment should describe what
   * the schema does. Not defaulted: an absent range and a flat one are
   * different facts, and the card says so.
   */
  recentRange: RecentRangeSchema.nullish(),
});

export type Synthesis = z.infer<typeof SynthesisSchema>;
export type Analysis = z.infer<typeof AnalysisSchema>;
export type RecentRangeShape = z.infer<typeof RecentRangeSchema>;
export type NewsSentiment = z.infer<typeof NewsSentimentSchema>;
export type Trend = Analysis["trend"];
