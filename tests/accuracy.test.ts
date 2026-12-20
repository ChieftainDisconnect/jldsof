// free signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { bucketByDay, summarizeAccuracy, withinDays, type ScoredCall } from "@/lib/eval/accuracy";

const NOW = new Date("2026-08-31T12:00:00.000Z");

function call(overrides: Partial<ScoredCall> = {}): ScoredCall {
  return {
    coinId: "bitcoin",
    trend: "bullish",
    confidence: 70,
    directionCorrect: true,
    createdAt: NOW,
    ...overrides,
  };
}

function at(iso: string): Date {
  return new Date(iso);
}

describe("summarizeAccuracy", () => {
  it("counts overall accuracy to one decimal", () => {
    const summary = summarizeAccuracy([
      call({ directionCorrect: true }),
      call({ directionCorrect: true }),
      call({ directionCorrect: false }),
    ]);

    expect(summary.overall).toEqual({ total: 3, correct: 2, accuracyPct: 66.7 });
  });

  it("reports no data as null rather than as zero percent", () => {
    // An agent that has made no calls is not an agent that is always wrong.
    const summary = summarizeAccuracy([]);

    expect(summary.overall).toEqual({ total: 0, correct: 0, accuracyPct: null });
    expect(summary.byCoin).toEqual([]);
    expect(summary.averageConfidence).toEqual({ whenCorrect: null, whenIncorrect: null });
  });

  it("breaks accuracy down by coin", () => {
    const summary = summarizeAccuracy([
      call({ coinId: "bitcoin", directionCorrect: true }),
      call({ coinId: "bitcoin", directionCorrect: false }),
      call({ coinId: "solana", directionCorrect: true }),
    ]);

    expect(summary.byCoin).toEqual([
      { coinId: "bitcoin", total: 2, correct: 1, accuracyPct: 50 },
      { coinId: "solana", total: 1, correct: 1, accuracyPct: 100 },
    ]);
  });

  it("breaks accuracy down by the call that was made", () => {
    const summary = summarizeAccuracy([
      call({ trend: "bullish", directionCorrect: true }),
      call({ trend: "neutral", directionCorrect: false }),
      call({ trend: "neutral", directionCorrect: false }),
    ]);

    expect(summary.byTrend).toEqual([
      { trend: "bullish", total: 1, correct: 1, accuracyPct: 100 },
      { trend: "neutral", total: 2, correct: 0, accuracyPct: 0 },
    ]);
  });

  it("separates average confidence on the calls it got right from the ones it got wrong", () => {
    const summary = summarizeAccuracy([
      call({ confidence: 90, directionCorrect: true }),
      call({ confidence: 80, directionCorrect: true }),
      call({ confidence: 40, directionCorrect: false }),
    ]);

    expect(summary.averageConfidence).toEqual({ whenCorrect: 85, whenIncorrect: 40 });
  });

  it("leaves a side null when nothing landed on it", () => {
    const summary = summarizeAccuracy([call({ confidence: 60, directionCorrect: true })]);

    expect(summary.averageConfidence).toEqual({ whenCorrect: 60, whenIncorrect: null });
  });
});

describe("bucketByDay", () => {
  it("returns one bucket per day in the window, oldest first", () => {
    const buckets = bucketByDay([], 3, NOW);

    expect(buckets.map((bucket) => bucket.date)).toEqual(["2026-08-29", "2026-08-30", "2026-08-31"]);
  });

  it("counts calls into the day they were made, in UTC", () => {
    const buckets = bucketByDay(
      [
        call({ createdAt: at("2026-08-30T23:59:00.000Z"), directionCorrect: true }),
        call({ createdAt: at("2026-08-31T00:01:00.000Z"), directionCorrect: false }),
      ],
      3,
      NOW,
    );

    expect(buckets[1]).toEqual({ date: "2026-08-30", total: 1, correct: 1, accuracyPct: 100 });
    expect(buckets[2]).toEqual({ date: "2026-08-31", total: 1, correct: 0, accuracyPct: 0 });
  });

  it("leaves a day with no calls null rather than zero", () => {
    // A day sift made no calls is not a day it got everything wrong, and a
    // chart that draws it as 0% invents a slump.
    const buckets = bucketByDay([call({ createdAt: at("2026-08-31T09:00:00.000Z") })], 2, NOW);

    expect(buckets[0]).toEqual({ date: "2026-08-30", total: 0, correct: 0, accuracyPct: null });
    expect(buckets[1]?.accuracyPct).toBe(100);
  });

  it("drops calls older than the window", () => {
    const buckets = bucketByDay([call({ createdAt: at("2026-08-01T09:00:00.000Z") })], 3, NOW);

    expect(buckets.every((bucket) => bucket.total === 0)).toBe(true);
  });

  it("averages several calls on the same day", () => {
    const day = at("2026-08-31T09:00:00.000Z");
    const buckets = bucketByDay(
      [
        call({ createdAt: day, directionCorrect: true }),
        call({ createdAt: day, directionCorrect: true }),
        call({ createdAt: day, directionCorrect: false }),
      ],
      1,
      NOW,
    );

    expect(buckets[0]).toEqual({ date: "2026-08-31", total: 3, correct: 2, accuracyPct: 66.7 });
  });
});

describe("withinDays", () => {
  it("keeps only calls made inside the window", () => {
    const recent = call({ createdAt: at("2026-08-25T12:00:00.000Z") });
    const old = call({ createdAt: at("2026-07-01T12:00:00.000Z") });

    expect(withinDays([recent, old], 30, NOW)).toEqual([recent]);
  });

  it("starts at a whole UTC day, so it covers exactly the days the chart draws", () => {
    // 30 days ending 31 Aug means the window opens at midnight on 2 Aug. Cutting
    // at "now minus 720 hours" instead would pull in part of 1 Aug, and the
    // headline count would then exceed what the bars add up to.
    const justInside = call({ createdAt: at("2026-08-02T00:00:00.000Z") });
    const justOutside = call({ createdAt: at("2026-08-01T23:59:59.000Z") });

    expect(withinDays([justInside, justOutside], 30, NOW)).toEqual([justInside]);
  });

  it("covers the same span the buckets do", () => {
    const buckets = bucketByDay([], 30, NOW);
    const edge = call({ createdAt: at(`${buckets[0]?.date}T00:00:00.000Z`) });

    expect(withinDays([edge], 30, NOW)).toEqual([edge]);
  });
});
