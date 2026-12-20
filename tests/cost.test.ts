// free signals: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { estimateCostUsd, type ModelCall } from "@/lib/pipeline/cost";

function synthesis(overrides: Partial<ModelCall> = {}): ModelCall {
  return {
    stage: "synthesis",
    model: "gemini-3.6-flash",
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    totalTokens: 2_000_000,
    ...overrides,
  };
}

describe("estimateCostUsd", () => {
  it("prices a call at the published per-million rates", () => {
    // 0.75 for a million in, 3.75 for a million out.
    expect(estimateCostUsd([synthesis()])).toBeCloseTo(4.5, 6);
  });

  it("adds up the two models a run bills", () => {
    const calls: ModelCall[] = [
      { stage: "extraction", model: "openai/gpt-oss-20b", inputTokens: 1_000_000, outputTokens: 1_000_000, totalTokens: 2_000_000 },
      synthesis(),
    ];

    // 0.075 + 0.30 for extraction, 0.75 + 3.75 for synthesis.
    expect(estimateCostUsd(calls)).toBeCloseTo(4.875, 6);
  });

  it("bills thinking tokens, which arrive only inside the total", () => {
    // Gemini reports 1000 in, 200 out, 1700 total: the missing 500 are thinking
    // tokens and Google charges them at the output rate.
    const call = synthesis({ inputTokens: 1000, outputTokens: 200, totalTokens: 1700 });

    const expected = (1000 / 1e6) * 0.75 + (700 / 1e6) * 3.75;
    expect(estimateCostUsd([call])).toBeCloseTo(expected, 8);
  });

  it("falls back to the reported output when no total was given", () => {
    const call = synthesis({ inputTokens: 1000, outputTokens: 200, totalTokens: undefined });

    const expected = (1000 / 1e6) * 0.75 + (200 / 1e6) * 3.75;
    expect(estimateCostUsd([call])).toBeCloseTo(expected, 8);
  });

  it("returns null for a model it has no price for", () => {
    // A cost that quietly drops one of two calls still looks like an answer.
    expect(estimateCostUsd([synthesis({ model: "some-new-model" })])).toBeNull();
  });

  it("returns null when the token counts are missing", () => {
    expect(estimateCostUsd([synthesis({ inputTokens: undefined })])).toBeNull();
    expect(estimateCostUsd([synthesis({ outputTokens: undefined, totalTokens: undefined })])).toBeNull();
  });

  it("costs nothing when nothing ran", () => {
    expect(estimateCostUsd([])).toBe(0);
  });
});
