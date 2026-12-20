// free signals: https://194-242-56-10.sslip.io/m/gh
import type { Trend } from "@/lib/pipeline/analysis-schema";
import type { CoinId } from "@/lib/providers/coins";

/**
 * The aggregation is a pure function over rows so the arithmetic can be tested
 * without a database. The query that produces the rows lives in src/lib/db.
 */

export type ScoredCall = {
  readonly coinId: CoinId;
  readonly trend: Trend;
  readonly confidence: number;
  readonly directionCorrect: boolean;
  /** When the call was made, not when it was scored: the chart is about sift's form over time. */
  readonly createdAt: Date;
};

export type Tally = {
  readonly total: number;
  readonly correct: number;
  /** Null rather than 0 when nothing has been scored: no data is not 0% accuracy. */
  readonly accuracyPct: number | null;
};

export type AccuracySummary = {
  readonly overall: Tally;
  readonly byCoin: ReadonlyArray<{ coinId: CoinId } & Tally>;
  readonly byTrend: ReadonlyArray<{ trend: Trend } & Tally>;
  /**
   * The calibration question: when sift was right, was it more confident than
   * when it was wrong? Two numbers that are nearly equal mean the confidence
   * score carries no information, which is worth knowing about your own agent.
   */
  readonly averageConfidence: {
    readonly whenCorrect: number | null;
    readonly whenIncorrect: number | null;
  };
};

export function summarizeAccuracy(calls: readonly ScoredCall[]): AccuracySummary {
  return {
    overall: tally(calls),
    byCoin: groupBy(calls, (call) => call.coinId).map(([coinId, group]) => ({ coinId, ...tally(group) })),
    byTrend: groupBy(calls, (call) => call.trend).map(([trend, group]) => ({ trend, ...tally(group) })),
    averageConfidence: {
      whenCorrect: mean(calls.filter((call) => call.directionCorrect).map((call) => call.confidence)),
      whenIncorrect: mean(calls.filter((call) => !call.directionCorrect).map((call) => call.confidence)),
    },
  };
}

function tally(calls: readonly ScoredCall[]): Tally {
  const total = calls.length;
  const correct = calls.filter((call) => call.directionCorrect).length;
  return {
    total,
    correct,
    accuracyPct: total === 0 ? null : Math.round((correct / total) * 1000) / 10,
  };
}

/** Insertion-ordered, so the output follows the order the calls came in. */
function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Array<[K, T[]]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return [...groups.entries()];
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.round((total / values.length) * 10) / 10;
}

export type DayBucket = {
  /** ISO date, UTC. */
  readonly date: string;
  readonly total: number;
  readonly correct: number;
  /** Null on a day with no scored calls, so a chart draws a gap rather than a zero. */
  readonly accuracyPct: number | null;
};

/**
 * The start of the window, shared by the bars and the headline stat.
 *
 * Both have to agree or the bars will not add up to the number printed above
 * them. Whole UTC days, because a bucket is a day: cutting at "now minus 30
 * times 24 hours" would include part of a day the chart does not draw.
 */
export function windowStart(days: number, now: Date = new Date()): Date {
  return startOfUtcDay(new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000));
}

/**
 * One bucket per day across the window, including the empty ones.
 *
 * Empty days are kept so the axis is time rather than "days sift happened to
 * work", and their accuracy is null rather than 0: a day with no calls is not a
 * day sift got everything wrong. UTC throughout, so the buckets do not shift
 * under a reader in another timezone.
 */
export function bucketByDay(calls: readonly ScoredCall[], days: number, now: Date = new Date()): DayBucket[] {
  const counts = new Map<string, { total: number; correct: number }>();

  const firstDay = windowStart(days, now);
  const buckets: DayBucket[] = [];

  for (const call of calls) {
    const key = toUtcDate(call.createdAt);
    if (call.createdAt < firstDay) continue;

    const bucket = counts.get(key) ?? { total: 0, correct: 0 };
    bucket.total += 1;
    if (call.directionCorrect) bucket.correct += 1;
    counts.set(key, bucket);
  }

  for (let offset = 0; offset < days; offset += 1) {
    const day = new Date(firstDay.getTime() + offset * 24 * 60 * 60 * 1000);
    const key = toUtcDate(day);
    const counted = counts.get(key);
    buckets.push({
      date: key,
      total: counted?.total ?? 0,
      correct: counted?.correct ?? 0,
      accuracyPct: counted && counted.total > 0 ? round1((counted.correct / counted.total) * 100) : null,
    });
  }

  return buckets;
}

/** The headline stat, over exactly the days the chart draws. */
export function withinDays(calls: readonly ScoredCall[], days: number, now: Date = new Date()): ScoredCall[] {
  const cutoff = windowStart(days, now);
  return calls.filter((call) => call.createdAt >= cutoff);
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function toUtcDate(date: Date): string {
  return startOfUtcDay(date).toISOString().slice(0, 10);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
