// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
/**
 * Where the price has actually been, computed rather than generated.
 *
 * The model used to be asked for "support" and "resistance" off a seven-point
 * weekly series. Seven numbers cannot locate a level, so it did the only thing
 * it could and produced round numbers near the current price, sometimes the
 * current price itself. Those were fabrications with a technical-analysis label
 * on them, in an app whose entire subject is not doing that.
 *
 * This replaces them with something the data can support: the observed high and
 * low over the last week, and the price bands the asset actually spent its time
 * in. No claim is made that any of it will hold or break. It is a description
 * of the past week, and it is arithmetic, so the model cannot round it into
 * something more impressive.
 */

import type { RecentRangeShape } from "@/lib/pipeline/analysis-schema";

/**
 * The shape is the schema's, not a second declaration of it. Two definitions of
 * one structure drift, and this one crosses a storage boundary.
 */
export type RecentRange = RecentRangeShape;

/** One band of prices the asset spent time in, busiest first. */
export type PriceZone = RecentRangeShape["zones"][number];

/**
 * Below this there is not enough of a week to describe. Returning null is the
 * honest answer; the card and the prompt both handle its absence.
 */
const MIN_POINTS = 12;

/** Buckets across the observed range. Twenty-four splits a week finely enough
 *  to separate two clusters without slicing one cluster into three. */
const BUCKETS = 24;

const MAX_ZONES = 3;

/**
 * A band has to hold more than its even share of the week to be worth naming.
 *
 * Without this the busiest-three rule finds bands in a week that had none: a
 * price that drifted evenly from one end of its range to the other came back
 * reported as "21 hours between $1.00 and $1.20", which is a concentration that
 * did not happen. That is the same fabrication this file exists to remove, so
 * the bar is stated in terms of the uniform share and a band that clears it is
 * genuinely where the price sat.
 */
const DENSITY_MULTIPLE = 1.6;

/** And a band nobody spent three hours in is a data point, not a band. */
const MIN_ZONE_POINTS = 3;

export function computeRecentRange(hourly: readonly number[]): RecentRange | null {
  const prices = hourly.filter((price) => Number.isFinite(price) && price > 0);
  if (prices.length < MIN_POINTS) return null;

  const low = Math.min(...prices);
  const high = Math.max(...prices);

  // A perfectly flat week is one zone, and dividing by its zero width is not a
  // clever way to find that out.
  if (high === low) {
    return { windowHours: prices.length, low, high, zones: [{ low, high, hours: prices.length }] };
  }

  const width = (high - low) / BUCKETS;
  const members: number[][] = Array.from({ length: BUCKETS }, () => []);

  for (const price of prices) {
    const index = Math.min(BUCKETS - 1, Math.floor((price - low) / width));
    members[index]?.push(price);
  }

  const threshold = Math.max(MIN_ZONE_POINTS, (prices.length / BUCKETS) * DENSITY_MULTIPLE);
  const qualifying = members
    .map((prices, index) => ({ index, prices }))
    .filter((bucket) => bucket.prices.length >= threshold)
    .map((bucket) => bucket.index);

  /*
   * Merged first, ranked second.
   *
   * Merging matters because a cluster straddling a bucket edge would otherwise
   * be reported as two zones, which reads as two findings when it is one. The
   * order matters just as much: ranking first and taking the top three would
   * spend the budget on three slices of one wide band and drop a genuine second
   * band entirely, and the band it did report would be short by however many
   * hours fell in the slices that lost.
   */
  const runs: number[][] = [];
  for (const index of qualifying) {
    const last = runs.at(-1);
    if (last && index === (last.at(-1) ?? -2) + 1) last.push(index);
    else runs.push([index]);
  }

  const zones = runs
    .map((run) => {
      // The zone's edges are real observed prices, not the bucket boundaries
      // that happened to catch them.
      const inRun = run.flatMap((index) => members[index] ?? []);
      return { low: Math.min(...inRun), high: Math.max(...inRun), hours: inRun.length };
    })
    .sort((a, b) => b.hours - a.hours)
    .slice(0, MAX_ZONES);

  return { windowHours: prices.length, low, high, zones };
}
