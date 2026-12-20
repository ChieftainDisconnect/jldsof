// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { APICallError, NoObjectGeneratedError, RetryError, generateObject } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { modelsForRole } from "@/lib/models/registry";
import { synthesize } from "@/lib/pipeline/synthesize";
import type { MarketSnapshot } from "@/lib/providers/coingecko";

vi.mock("@ai-sdk/google", () => ({ google: () => "stub-model" }));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, generateObject: vi.fn() };
});

const generateObjectMock = vi.mocked(generateObject);

const market: MarketSnapshot = {
  coinId: "bitcoin",
  symbol: "BTC",
  name: "Bitcoin",
  priceUsd: 100_000,
  change24hPct: 0.5,
  volume24hUsd: 1,
  marketCapUsd: 1,
  series7d: [100_000],
  hourly: [100_000],
  fetchedAt: "2026-08-31T10:00:00.000Z",
};

const context = {
  market,
  coverage: "coin" as const,
  bullets: [],
  headlines: [],
  sentiment: null,
  range: null,
};

const synthesis = {
  trend: "neutral" as const,
  confidence: 50,

  summary: "Flat.",
  catalysts: [],
  risks: [],
};

function schemaMiss() {
  return new NoObjectGeneratedError({
    response: { id: "r", timestamp: new Date(0), modelId: "stub" },
    usage: {} as never,
    finishReason: "stop",
  });
}

function quotaExceeded() {
  return new APICallError({
    message: "You exceeded your current quota, please check your plan and billing details.",
    url: "https://generativelanguage.googleapis.com",
    requestBodyValues: {},
    statusCode: 429,
  });
}

function timeout() {
  const error = new Error("The operation was aborted due to timeout");
  error.name = "TimeoutError";
  return error;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  generateObjectMock.mockReset();
});

describe("synthesize", () => {
  it("retries a schema miss once, then succeeds", async () => {
    generateObjectMock
      .mockRejectedValueOnce(schemaMiss())
      .mockResolvedValueOnce({ object: synthesis, usage: {} } as never);

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
  });

  it("retries a provider stall, which is transient rather than a bad request", async () => {
    generateObjectMock
      .mockRejectedValueOnce(timeout())
      .mockResolvedValueOnce({ object: synthesis, usage: {} } as never);

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
  });

  it("does not retry a failure a second attempt cannot fix", async () => {
    generateObjectMock.mockRejectedValue(new Error("API key not valid"));

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain("API key not valid");
  });

  it("moves to another model on a rate limit rather than giving up", async () => {
    // Phase 5 changed this: a spent model is a reason to try the next one, not
    // a reason to tell somebody to come back tomorrow.
    generateObjectMock
      .mockRejectedValueOnce(quotaExceeded())
      .mockResolvedValueOnce({ object: synthesis, usage: {} } as never);

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.notices[0]).toContain("Switched away");
  });

  it("reports an exhausted quota only once every model is spent", async () => {
    generateObjectMock.mockRejectedValue(quotaExceeded());

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(modelsForRole("synthesis").length);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // Actionable advice, not a generic failure: waiting actually helps here.
    expect(result.error.kind).toBe("rate_limited");
  });

  it("sees an exhausted quota through the RetryError the SDK wraps it in", async () => {
    generateObjectMock.mockRejectedValue(
      new RetryError({
        message: "Failed after 3 attempts.",
        reason: "maxRetriesExceeded",
        errors: [quotaExceeded()],
      }),
    );

    const result = await synthesize(context);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("rate_limited");
  });

  it("retries a provider having a bad moment", async () => {
    generateObjectMock
      .mockRejectedValueOnce(
        new APICallError({
          message: "internal error",
          url: "https://generativelanguage.googleapis.com",
          requestBodyValues: {},
          statusCode: 503,
          isRetryable: true,
        }),
      )
      .mockResolvedValueOnce({ object: synthesis, usage: {} } as never);

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
  });

  it("does not retry a rejected request, whatever the SDK thinks", async () => {
    // 400 means the request itself is wrong, so a second identical one is waste.
    generateObjectMock.mockRejectedValue(
      new APICallError({
        message: "invalid argument",
        url: "https://generativelanguage.googleapis.com",
        requestBodyValues: {},
        statusCode: 400,
        isRetryable: false,
      }),
    );

    const result = await synthesize(context);

    expect(generateObjectMock).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
  });

  it("gives up on a schema miss after the second attempt on the same model", async () => {
    generateObjectMock.mockRejectedValue(schemaMiss());

    const result = await synthesize(context);

    // Two attempts on the first model, then the error is surfaced rather than
    // reproduced on every other model in the catalogue.
    expect(generateObjectMock).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(false);
  });
});
