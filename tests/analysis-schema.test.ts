import { describe, expect, it } from "vitest";

import { AnalysisSchema } from "@/lib/pipeline/analysis-schema";

const valid = {
  trend: "bullish",
  confidence: 72,
  recentRange: { windowHours: 168, low: 92_000, high: 105_000, zones: [{ low: 96_000, high: 99_000, hours: 80 }] },
  summary: "Price held above the weekly low and volume is steady.",
  catalysts: ["An ETF decision is due this week."],
  risks: ["A close below support would invalidate the setup."],
  newsSentiment: { score: 0.42, label: "positive", headlineCount: 9 },
};

describe("AnalysisSchema", () => {
  it("accepts a well formed analysis", () => {
    expect(AnalysisSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects a trend outside the enum", () => {
    const result = AnalysisSchema.safeParse({ ...valid, trend: "very bullish" });
    expect(result.success).toBe(false);
  });

  it("rejects confidence outside 0-100", () => {
    expect(AnalysisSchema.safeParse({ ...valid, confidence: 140 }).success).toBe(false);
    expect(AnalysisSchema.safeParse({ ...valid, confidence: -1 }).success).toBe(false);
  });

  it("rejects more than three key levels on a side", () => {
    const result = AnalysisSchema.safeParse({
      ...valid,
      recentRange: { windowHours: 168, low: 1, high: 2, zones: [{ low: 1, high: 1.2, hours: 3 }, { low: 1.3, high: 1.4, hours: 2 }, { low: 1.5, high: 1.6, hours: 1 }, { low: 1.7, high: 1.8, hours: 1 }] },
    });
    expect(result.success).toBe(false);
  });

  it("accepts a null newsSentiment, which is what an unavailable model produces", () => {
    expect(AnalysisSchema.safeParse({ ...valid, newsSentiment: null }).success).toBe(true);
  });

  it("rejects a sentiment score outside -1 to 1", () => {
    const result = AnalysisSchema.safeParse({
      ...valid,
      newsSentiment: { score: 1.4, label: "positive", headlineCount: 9 },
    });
    expect(result.success).toBe(false);
  });

  it("rejects a missing field", () => {
    const withoutSummary: Record<string, unknown> = { ...valid };
    delete withoutSummary.summary;
    expect(AnalysisSchema.safeParse(withoutSummary).success).toBe(false);
  });
});
