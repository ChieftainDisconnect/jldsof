// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkRateLimit, clientKey } from "@/lib/rate-limit";

const LIMIT = 3;
const WINDOW = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

describe("checkRateLimit", () => {
  it("allows requests up to the limit and counts down what is left", () => {
    expect(checkRateLimit("a", LIMIT, WINDOW).remaining).toBe(2);
    expect(checkRateLimit("a", LIMIT, WINDOW).remaining).toBe(1);
    expect(checkRateLimit("a", LIMIT, WINDOW).remaining).toBe(0);
  });

  it("refuses the request after the limit", () => {
    for (let i = 0; i < LIMIT; i += 1) checkRateLimit("a", LIMIT, WINDOW);

    const blocked = checkRateLimit("a", LIMIT, WINDOW);

    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("counts each caller separately", () => {
    for (let i = 0; i < LIMIT; i += 1) checkRateLimit("a", LIMIT, WINDOW);

    expect(checkRateLimit("a", LIMIT, WINDOW).allowed).toBe(false);
    expect(checkRateLimit("b", LIMIT, WINDOW).allowed).toBe(true);
  });

  it("lets a caller through again once the window passes", () => {
    vi.useFakeTimers();
    for (let i = 0; i < LIMIT; i += 1) checkRateLimit("a", LIMIT, WINDOW);
    expect(checkRateLimit("a", LIMIT, WINDOW).allowed).toBe(false);

    vi.advanceTimersByTime(WINDOW + 1);

    expect(checkRateLimit("a", LIMIT, WINDOW).allowed).toBe(true);
  });

  it("does not let a blocked caller push its own reset away", () => {
    vi.useFakeTimers();
    for (let i = 0; i < LIMIT; i += 1) checkRateLimit("a", LIMIT, WINDOW);

    // Hammering while blocked must not extend the window, or a script could
    // lock itself out forever and never notice it was rate limited.
    vi.advanceTimersByTime(WINDOW - 1000);
    checkRateLimit("a", LIMIT, WINDOW);
    vi.advanceTimersByTime(1002);

    expect(checkRateLimit("a", LIMIT, WINDOW).allowed).toBe(true);
  });
});

describe("clientKey", () => {
  it("takes the first address from x-forwarded-for", () => {
    const request = new Request("https://sift.test", {
      headers: { "x-forwarded-for": "203.0.113.5, 70.41.3.18" },
    });

    expect(clientKey(request)).toBe("203.0.113.5");
  });

  it("falls back to a shared key when the header is missing", () => {
    // Everyone unidentified shares one bucket, which is the safe direction: it
    // limits more, not less.
    expect(clientKey(new Request("https://sift.test"))).toBe("unknown");
  });

  it("ignores an empty header", () => {
    const request = new Request("https://sift.test", { headers: { "x-forwarded-for": "  " } });

    expect(clientKey(request)).toBe("unknown");
  });
});
