// free signals: https://194-242-56-10.sslip.io/m/gh
import type { Result } from "@/lib/result";

/** FinBERT returns a probability for each of the three classes; we keep all of them. */
export type ItemSentiment = {
  readonly positive: number;
  readonly negative: number;
  readonly neutral: number;
};

export type SentimentErrorKind = "timeout" | "network" | "bad_response" | "rate_limited" | "not_configured";

export type SentimentError = {
  readonly kind: SentimentErrorKind;
  readonly message: string;
};

/**
 * What a classifier returns.
 *
 * The scores used to be the whole payload, which was fine while the only
 * classifier was a hosted model billed by nobody. A fallback that spends tokens
 * has to be able to say so, or the run reports a cost with a paid call missing
 * from it.
 */
export type SentimentScores = {
  /** One score per input, in the same order. */
  readonly items: readonly ItemSentiment[];
  /**
   * Present only when a billed model produced these.
   *
   * Declared here rather than imported from the pipeline: providers are the
   * innermost layer and importing from pipeline would point a dependency
   * outward, which is the one thing the architecture rule forbids. The pipeline
   * maps this onto its own ModelCall, which is the same shape.
   */
  readonly call?: {
    readonly stage: string;
    readonly model: string;
    readonly inputTokens: number | undefined;
    readonly outputTokens: number | undefined;
    readonly totalTokens: number | undefined;
  };
  /** Model switches that happened while producing them. */
  readonly notices?: readonly string[];
};

export interface SentimentModel {
  readonly name: string;
  score(
    texts: readonly string[],
    signal?: AbortSignal,
  ): Promise<Result<SentimentScores, SentimentError>>;
}
