// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { computeRecentRange } from "@/lib/pipeline/price-range";

/**
 * A week that spent most of its time in two places: a long stretch around
 * $1.00 and a shorter one around $1.40, with a handful of hours in between.
 * That shape is the whole point of the change: seven daily closes cannot show
 * it, and the model was inventing round numbers to fill the gap.
 */
function twoClusters(): number[] {
  return [
    ...Array.from({ length: 80 }, (_, i) => 1.0 + (i % 4) * 0.005),
    ...Array.from({ length: 8 }, (_, i) => 1.18 + i * 0.01),
    ...Array.from({ length: 40 }, (_, i) => 1.4 + (i % 3) * 0.004),
  ];
}

describe("computeRecentRange", () => {
  it("reports the observed high and low, not a rounded version of them", () => {
    const range = computeRecentRange(twoClusters());

    expect(range).not.toBeNull();
    expect(range?.low).toBeCloseTo(1.0, 6);
    expect(range?.high).toBeCloseTo(1.408, 6);
    expect(range?.windowHours).toBe(128);
  });

  it("finds the bands the price actually sat in", () => {
    const range = computeRecentRange(twoClusters());
    const zones = range?.zones ?? [];

    // Busiest first, and the busy band is the one with 80 of the 128 hours.
    expect(zones.length).toBeGreaterThanOrEqual(2);
    expect(zones[0]?.hours).toBe(80);
    expect(zones[0]?.low).toBeCloseTo(1.0, 6);
    expect(zones[0]?.high).toBeCloseTo(1.015, 6);

    expect(zones[1]?.hours).toBe(40);
    expect(zones[1]?.low).toBeCloseTo(1.4, 6);
    expect(zones[1]?.high).toBeCloseTo(1.408, 6);

    // The eight hours spent crossing between them are not a band.
    expect(zones).toHaveLength(2);
  });

  it("finds no bands in a week that had none", () => {
    /*
     * A price that drifted evenly across its range sat nowhere in particular.
     * The first version of this reported "21 hours between $1.00 and $1.20"
     * for exactly this series, which is a concentration that did not happen
     * and the same fabrication the whole change exists to remove.
     */
    const drift = Array.from({ length: 168 }, (_, i) => 1 + i * 0.01);
    const range = computeRecentRange(drift);

    expect(range?.zones).toEqual([]);
    // The range itself is still reported. It is measured, so it is still true.
    expect(range?.low).toBe(1);
    expect(range?.high).toBeCloseTo(2.67, 6);
  });

  it("merges a cluster that straddles a bucket edge into one band", () => {
    // A hundred hours inside a narrow span, plus a brief excursion that widens
    // the range enough for the cluster to cross a bucket boundary. Reported
    // separately those buckets would read as two findings where there is one.
    const straddling = [
      ...Array.from({ length: 100 }, (_, i) => 10 + i * 0.0015),
      ...Array.from({ length: 5 }, () => 12),
    ];
    const zones = computeRecentRange(straddling)?.zones ?? [];

    expect(zones).toHaveLength(1);
    expect(zones[0]?.hours).toBe(100);
    expect(zones[0]?.low).toBeCloseTo(10, 6);
    expect(zones[0]?.high).toBeCloseTo(10.1485, 6);
  });

  it("keeps a wide band whole instead of spending the budget on slices of it", () => {
    /*
     * A 120-hour band spread across three buckets, and a separate 20-hour band
     * well away from it. Ranking buckets before merging them took the three
     * slices of the wide band as the top three, merged them into one zone, and
     * dropped the second band entirely; a narrower version of the same input
     * reported the wide band short of its real hours. Merging first fixes both.
     */
    const wide = [
      ...Array.from({ length: 120 }, (_, i) => 20 + i * 0.0958),
      ...Array.from({ length: 20 }, () => 62),
      ...Array.from({ length: 2 }, () => 70),
    ];
    const zones = computeRecentRange(wide)?.zones ?? [];

    expect(zones).toHaveLength(2);
    expect(zones[0]?.hours).toBe(120);
    expect(zones[0]?.low).toBeCloseTo(20, 6);
    expect(zones[0]?.high).toBeCloseTo(31.4, 1);
    expect(zones[1]?.hours).toBe(20);
    expect(zones[1]?.low).toBe(62);
  });

  it("handles a week that did not move without dividing by zero", () => {
    const flat = Array.from({ length: 168 }, () => 42);
    const range = computeRecentRange(flat);

    expect(range?.low).toBe(42);
    expect(range?.high).toBe(42);
    expect(range?.zones).toEqual([{ low: 42, high: 42, hours: 168 }]);
  });

  it("says nothing rather than describing a week it does not have", () => {
    // The old behaviour was to hand seven points to a model and let it produce
    // levels anyway. Too little history is now an absence, not a guess.
    expect(computeRecentRange([1, 2, 3, 4, 5, 6, 7])).toBeNull();
    expect(computeRecentRange([])).toBeNull();
  });

  it("ignores gaps in the feed rather than ranging down to zero", () => {
    const withGaps = [...Array.from({ length: 30 }, () => 100), 0, Number.NaN];
    const range = computeRecentRange(withGaps);

    expect(range?.low).toBe(100);
    expect(range?.windowHours).toBe(30);
  });
});
