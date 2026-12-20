// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import type { Trend } from "@/lib/pipeline/analysis-schema";

/**
 * How sift keeps score.
 *
 * The whole project rests on this file being boring and honest. Every rule here
 * is fixed before the data arrives, because a scoring rule chosen after seeing
 * the results is not a measurement, it is a story.
 */

export type Verdict = {
  readonly priceChangePct: number;
  readonly directionCorrect: boolean;
};

/**
 * A directional call, judged on direction alone.
 *
 * bullish is correct when the price rose, bearish when it fell. Neither asks
 * how far: sift predicts a direction, so grading it on magnitude would score a
 * claim it never made.
 *
 * neutral is the reason the threshold exists. Without a dead zone, "neutral"
 * could never be wrong, because any real price move is either up or down and
 * one of those would always be readable as flat-ish. The threshold forces
 * neutral to be a falsifiable claim: the price has to actually stay put.
 */
export function scoreDirection(trend: Trend, priceChangePct: number, neutralThresholdPct: number): boolean {
  switch (trend) {
    case "bullish":
      return priceChangePct > 0;
    case "bearish":
      return priceChangePct < 0;
    case "neutral":
      return Math.abs(priceChangePct) < neutralThresholdPct;
  }
}

/**
 * Null, not zero, when the reference price cannot support a percentage.
 *
 * Returning 0 would avoid the division by zero and then quietly record "the
 * price was flat", which is a verdict sift never earned. A row it cannot score
 * has to stay unscored.
 */
export function priceChangePct(priceAtAnalysis: number, priceAtEvaluation: number): number | null {
  if (!Number.isFinite(priceAtAnalysis) || priceAtAnalysis <= 0) return null;
  if (!Number.isFinite(priceAtEvaluation) || priceAtEvaluation < 0) return null;

  const change = ((priceAtEvaluation - priceAtAnalysis) / priceAtAnalysis) * 100;
  return Math.round(change * 10_000) / 10_000;
}

/**
 * The moment an analysis becomes old enough to judge. Pulled out of the query so
 * the horizon arithmetic can be tested without a database, and so a caller can
 * pin `now` instead of racing the clock.
 */
export function evaluationCutoff(horizonDays: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - horizonDays * 24 * 60 * 60 * 1000);
}

/** Null when the prices cannot be compared, so the caller leaves the row for next time. */
export function judge(
  trend: Trend,
  priceAtAnalysis: number,
  priceAtEvaluation: number,
  neutralThresholdPct: number,
): Verdict | null {
  const change = priceChangePct(priceAtAnalysis, priceAtEvaluation);
  if (change === null) return null;

  return { priceChangePct: change, directionCorrect: scoreDirection(trend, change, neutralThresholdPct) };
}
