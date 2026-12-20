// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { APICallError, RetryError } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { modelsForRole } from "@/lib/models/registry";
import { candidatesFor, isRateLimited, runWithFallback } from "@/lib/models/run";
import { readUsage, recordUsage, markExhausted } from "@/lib/models/usage";
import type { ModelSpec } from "@/lib/models/registry";

vi.mock("@/lib/models/usage", { spy: true });
vi.mock("@/lib/models/registry", { spy: true });

function rateLimit() {
  return new APICallError({
    message: "quota exceeded",
    url: "https://example.test",
    requestBodyValues: {},
    statusCode: 429,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(readUsage).mockResolvedValue(new Map());
  vi.mocked(recordUsage).mockResolvedValue();
  vi.mocked(markExhausted).mockResolvedValue();
});

afterEach(() => {
  delete process.env.MODEL_DAILY_LIMITS;
});

describe("the catalogue", () => {
  it("offers every role at least one model", () => {
    expect(modelsForRole("intent").length).toBeGreaterThan(0);
    expect(modelsForRole("extraction").length).toBeGreaterThan(0);
    expect(modelsForRole("synthesis").length).toBeGreaterThan(0);
  });

  it("orders candidates by priority", () => {
    const priorities = modelsForRole("synthesis").map((model) => model.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
  });

  it("gives synthesis a fallback that is not metered by us", () => {
    // Every Gemini tier can run dry on the same day, so the last resort has to
    // be a model whose allowance we are not counting down.
    const last = modelsForRole("synthesis").at(-1);
    expect(last?.dailyRequestLimit).toBeNull();
  });
});

describe("candidatesFor", () => {
  it("drops a model that has spent its allowance", async () => {
    const [first] = modelsForRole("synthesis");
    if (!first?.dailyRequestLimit) throw new Error("expected a metered first choice");

    vi.mocked(readUsage).mockResolvedValue(
      new Map([[first.id, { model: first.id, requests: first.dailyRequestLimit, inputTokens: 0, outputTokens: 0 }]]),
    );

    const candidates = await candidatesFor("synthesis");

    expect(candidates.map((model) => model.id)).not.toContain(first.id);
    expect(candidates.length).toBeGreaterThan(0);
  });

  it("keeps an unmetered model whatever its usage", async () => {
    const unmetered = modelsForRole("extraction").find((model) => model.dailyRequestLimit === null);
    if (!unmetered) throw new Error("expected an unmetered extraction model");

    vi.mocked(readUsage).mockResolvedValue(
      new Map([[unmetered.id, { model: unmetered.id, requests: 10_000, inputTokens: 0, outputTokens: 0 }]]),
    );

    expect((await candidatesFor("extraction")).map((m) => m.id)).toContain(unmetered.id);
  });
});

describe("runWithFallback", () => {
  it("uses the first candidate and records what it cost", async () => {
    const result = await runWithFallback("synthesis", async (spec: ModelSpec) => ({
      value: `ran on ${spec.id}`,
      usage: { inputTokens: 100, outputTokens: 50 },
    }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.model).toBe(modelsForRole("synthesis")[0]?.id);
    expect(result.data.notices).toEqual([]);
    expect(vi.mocked(recordUsage)).toHaveBeenCalledWith(result.data.model, {
      inputTokens: 100,
      outputTokens: 50,
    });
  });

  it("hands off when a provider hangs instead of failing the run", async () => {
    /*
     * The outage this exists for. Gemini returned 503s for about an hour and
     * our call hung until its own ceiling, arriving here as a TimeoutError.
     * That is neither a NoObjectGeneratedError nor an APICallError, so the
     * chain used to stop at the first candidate and fail the run with a Groq
     * model sitting unused behind it.
     */
    const hang = Object.assign(new Error("The operation was aborted due to timeout"), {
      name: "TimeoutError",
    });
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(hang)
      .mockImplementation(async (spec: ModelSpec) => ({ value: spec.id, usage: {} }));

    const result = await runWithFallback("synthesis", attempt);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [first, second] = modelsForRole("synthesis");
    expect(result.data.model).toBe(second?.id);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(first?.id).not.toBe(result.data.model);
  });

  it("stops the chain when the caller gave up rather than trying everyone", async () => {
    // A stop is not a provider failing. Walking the catalogue on a cancelled
    // run spends models on an answer nobody is waiting for.
    const controller = new AbortController();
    const attempt = vi.fn().mockImplementation(async () => {
      controller.abort();
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });

    const result = await runWithFallback("synthesis", attempt, { signal: controller.signal });

    expect(result.ok).toBe(false);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("stops walking the chain once the time budget is spent", async () => {
    // Four candidates at thirty seconds each is longer than the route may run,
    // so the chain has to stop on the clock, not on the catalogue running out.
    const attempt = vi.fn().mockImplementation(async () => {
      throw Object.assign(new Error("slow"), { name: "TimeoutError" });
    });

    const result = await runWithFallback("synthesis", attempt, { budgetMs: -1 });

    expect(result.ok).toBe(false);
    // The first candidate always runs; the budget only stops the ones after it.
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("moves to the next model when one is rate limited, and says so", async () => {
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(rateLimit())
      .mockImplementation(async (spec: ModelSpec) => ({ value: spec.id, usage: {} }));

    const result = await runWithFallback("synthesis", attempt);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [first, second] = modelsForRole("synthesis");
    expect(result.data.model).toBe(second?.id);
    expect(result.data.notices[0]).toContain(first?.id);
    // The provider is the authority on its own limit, so it is written off.
    expect(vi.mocked(markExhausted)).toHaveBeenCalledWith(first?.id, first?.dailyRequestLimit);
  });

  it("sees a rate limit through the RetryError the SDK wraps it in", async () => {
    const wrapped = new RetryError({
      message: "Failed after 2 attempts.",
      reason: "maxRetriesExceeded",
      errors: [rateLimit()],
    });
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(wrapped)
      .mockImplementation(async (spec: ModelSpec) => ({ value: spec.id, usage: {} }));

    expect((await runWithFallback("synthesis", attempt)).ok).toBe(true);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("stops at a failure another model would reproduce", async () => {
    // A rejected key fails identically everywhere, and walking the catalogue
    // would bury the real error under three more failures.
    const attempt = vi.fn().mockRejectedValue(new Error("API key not valid"));

    const result = await runWithFallback("synthesis", attempt);

    expect(attempt).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("all_models_failed");
    expect(result.error.message).toContain("API key not valid");
  });

  it("tries a better model when one cannot hold the schema", async () => {
    // Observed live: gpt-oss-20b rejects its own JSON often enough to matter.
    // Groq reports it as a 400, so the status code alone cannot classify it.
    const cannotHoldSchema = new APICallError({
      message: "Failed to generate JSON. Please adjust your prompt.",
      url: "https://api.groq.com",
      requestBodyValues: {},
      statusCode: 400,
    });
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(cannotHoldSchema)
      .mockImplementation(async (spec: ModelSpec) => ({ value: spec.id, usage: {} }));

    const result = await runWithFallback("extraction", attempt);

    expect(attempt).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.model).toBe(modelsForRole("extraction")[1]?.id);
    expect(result.data.notices[0]).toContain("could not produce a valid answer");
  });

  it("tries another model when the provider has a bad moment", async () => {
    const serverError = new APICallError({
      message: "internal error",
      url: "https://api.groq.com",
      requestBodyValues: {},
      statusCode: 503,
    });
    const attempt = vi
      .fn()
      .mockRejectedValueOnce(serverError)
      .mockImplementation(async (spec: ModelSpec) => ({ value: spec.id, usage: {} }));

    expect((await runWithFallback("extraction", attempt)).ok).toBe(true);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("says the whole role is rate limited when every model refuses", async () => {
    // Distinct from a generation failure on purpose: waiting fixes this one, so
    // the reader deserves to be told that rather than sent to the prompt.
    const attempt = vi.fn().mockRejectedValue(rateLimit());

    const result = await runWithFallback("synthesis", attempt);

    expect(attempt).toHaveBeenCalledTimes(modelsForRole("synthesis").length);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("all_models_rate_limited");
  });

  it("says so when nothing is left to try, without making a request", async () => {
    // Only reachable once every model for a role is metered and spent, which
    // the shipped catalogue prevents (see the catalogue test above). Configured
    // limits can still create it, so the branch is exercised here directly.
    vi.mocked(modelsForRole).mockReturnValue([
      { id: "only-model", provider: "groq", roles: ["intent"], dailyRequestLimit: 5, priority: 1 },
    ]);
    vi.mocked(readUsage).mockResolvedValue(
      new Map([["only-model", { model: "only-model", requests: 5, inputTokens: 0, outputTokens: 0 }]]),
    );

    const attempt = vi.fn();
    const result = await runWithFallback("intent", attempt);

    // No request is made at all: the cheapest call is the one never sent.
    expect(attempt).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("no_model_available");
  });
});

describe("isRateLimited", () => {
  it("recognises a bare 429 and a wrapped one", () => {
    expect(isRateLimited(rateLimit())).toBe(true);
    expect(
      isRateLimited(new RetryError({ message: "x", reason: "maxRetriesExceeded", errors: [rateLimit()] })),
    ).toBe(true);
  });

  it("does not mistake other failures for a rate limit", () => {
    expect(isRateLimited(new Error("boom"))).toBe(false);
    expect(
      isRateLimited(
        new APICallError({ message: "bad", url: "u", requestBodyValues: {}, statusCode: 400 }),
      ),
    ).toBe(false);
  });
});
