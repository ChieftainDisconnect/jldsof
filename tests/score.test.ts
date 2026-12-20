// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { judge, priceChangePct, scoreDirection } from "@/lib/eval/score";

const THRESHOLD = 2;

describe("scoreDirection", () => {
  // The full grid, because this function is the project's definition of "right".
  const cases: Array<[string, Parameters<typeof scoreDirection>[0], number, boolean]> = [
    ["bullish and the price rose", "bullish", 5, true],
    ["bullish and the price barely rose", "bullish", 0.1, true],
    ["bullish and the price fell", "bullish", -5, false],
    ["bullish and the price did not move", "bullish", 0, false],

    ["bearish and the price fell", "bearish", -5, true],
    ["bearish and the price barely fell", "bearish", -0.1, true],
    ["bearish and the price rose", "bearish", 5, false],
    ["bearish and the price did not move", "bearish", 0, false],

    ["neutral and the price held", "neutral", 0, true],
    ["neutral and the price drifted inside the threshold", "neutral", 1.9, true],
    ["neutral and the price drifted down inside the threshold", "neutral", -1.9, true],
    ["neutral and the price broke the threshold", "neutral", 2.1, false],
    ["neutral and the price broke the threshold downward", "neutral", -2.1, false],
  ];

  it.each(cases)("%s", (_label, trend, change, expected) => {
    expect(scoreDirection(trend, change, THRESHOLD)).toBe(expected);
  });

  it("treats a move exactly on the threshold as not flat", () => {
    // The boundary has to fall one way on purpose. Strictly-less-than means a
    // call of neutral has to beat the threshold, not merely reach it.
    expect(scoreDirection("neutral", 2, THRESHOLD)).toBe(false);
    expect(scoreDirection("neutral", -2, THRESHOLD)).toBe(false);
  });

  it("respects a configured threshold rather than a hardcoded one", () => {
    expect(scoreDirection("neutral", 4, 5)).toBe(true);
    expect(scoreDirection("neutral", 4, 3)).toBe(false);
  });
});

describe("priceChangePct", () => {
  it("computes the move against the price at analysis time", () => {
    expect(priceChangePct(100, 110)).toBe(10);
    expect(priceChangePct(100, 90)).toBe(-10);
    expect(priceChangePct(100, 100)).toBe(0);
  });

  it("refuses to score against an unusable reference price", () => {
    // Zero would avoid the division but record "flat", a verdict sift never earned.
    expect(priceChangePct(0, 100)).toBeNull();
    expect(priceChangePct(-5, 100)).toBeNull();
    expect(priceChangePct(Number.NaN, 100)).toBeNull();
    expect(priceChangePct(100, Number.NaN)).toBeNull();
  });
});

describe("judge", () => {
  it("pairs the measured move with the verdict", () => {
    expect(judge("bullish", 100, 106, THRESHOLD)).toEqual({
      priceChangePct: 6,
      directionCorrect: true,
    });
  });

  it("scores a neutral call correct when the price barely moved", () => {
    expect(judge("neutral", 100, 101, THRESHOLD)).toEqual({
      priceChangePct: 1,
      directionCorrect: true,
    });
  });

  it("scores a neutral call wrong when the price ran away", () => {
    expect(judge("neutral", 100, 108, THRESHOLD)).toEqual({
      priceChangePct: 8,
      directionCorrect: false,
    });
  });

  it("returns nothing at all rather than a verdict it cannot justify", () => {
    expect(judge("bullish", 0, 100, THRESHOLD)).toBeNull();
  });
});
