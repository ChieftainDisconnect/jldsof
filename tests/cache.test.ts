// free signals: https://194-242-56-10.sslip.io/m/gh
import { afterEach, describe, expect, it, vi } from "vitest";

import { cacheRead, cacheSize, cacheWrite } from "@/lib/cache";

afterEach(() => {
  vi.useRealTimers();
});

describe("the ttl cache", () => {
  it("returns a value written inside its window", () => {
    cacheWrite("k", { price: 100 }, 1000);

    expect(cacheRead<{ price: number }>("k")).toEqual({ price: 100 });
  });

  it("returns nothing for a key it has never seen", () => {
    expect(cacheRead("missing")).toBeUndefined();
  });

  it("stops returning a value once the ttl has passed", () => {
    vi.useFakeTimers();
    cacheWrite("k", "value", 1000);

    vi.advanceTimersByTime(999);
    expect(cacheRead("k")).toBe("value");

    vi.advanceTimersByTime(2);
    expect(cacheRead("k")).toBeUndefined();
  });

  it("treats the exact expiry moment as expired", () => {
    // The boundary has to fall one way deliberately, and serving a value at the
    // instant its ttl runs out is the wrong way.
    vi.useFakeTimers();
    cacheWrite("k", "value", 1000);

    vi.advanceTimersByTime(1000);
    expect(cacheRead("k")).toBeUndefined();
  });

  it("drops an expired entry rather than keeping it around", () => {
    vi.useFakeTimers();
    cacheWrite("k", "value", 1000);
    vi.advanceTimersByTime(1001);

    expect(cacheSize()).toBe(0);
  });

  it("refuses to store anything with a zero or negative ttl", () => {
    cacheWrite("k", "value", 0);
    cacheWrite("j", "value", -1);

    expect(cacheRead("k")).toBeUndefined();
    expect(cacheRead("j")).toBeUndefined();
  });

  it("overwrites a key rather than accumulating copies", () => {
    cacheWrite("k", "first", 1000);
    cacheWrite("k", "second", 1000);

    expect(cacheRead("k")).toBe("second");
    expect(cacheSize()).toBe(1);
  });

  it("stays bounded when far more keys are written than it holds", () => {
    for (let i = 0; i < 500; i += 1) cacheWrite(`k${i}`, i, 60_000);

    // The oldest writes are evicted, so the newest key must still be there.
    expect(cacheSize()).toBeLessThanOrEqual(200);
    expect(cacheRead("k499")).toBe(499);
  });
});
