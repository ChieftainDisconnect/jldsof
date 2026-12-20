import { afterEach, describe, expect, it } from "vitest";

import { findAnalysesDueForEvaluation, storeAnalysis } from "@/lib/db/queries";
import { evaluationCutoff } from "@/lib/eval/score";

const NOW = new Date("2026-08-31T12:00:00.000Z");

afterEach(() => {
  delete process.env.DATABASE_URL;
});

describe("evaluationCutoff", () => {
  it("puts the cutoff a whole horizon behind now", () => {
    expect(evaluationCutoff(3, NOW).toISOString()).toBe("2026-08-28T12:00:00.000Z");
  });

  it("accepts a horizon measured in fractions of a day, which is how the loop gets tested", () => {
    // Five minutes: the roadmap's own suggestion for proving the loop works
    // without waiting three days for it.
    const fiveMinutes = 5 / (24 * 60);
    expect(evaluationCutoff(fiveMinutes, NOW).toISOString()).toBe("2026-08-31T11:55:00.000Z");
  });

  it("moves with the horizon, so a longer wait reaches further back", () => {
    expect(evaluationCutoff(7, NOW).getTime()).toBeLessThan(evaluationCutoff(3, NOW).getTime());
  });
});

describe("database access without a connection string", () => {
  it("reports a missing database instead of throwing", async () => {
    const due = await findAnalysesDueForEvaluation(3);

    expect(due.ok).toBe(false);
    if (due.ok) return;
    expect(due.error.kind).toBe("not_configured");
  });

  it("lets an analysis run finish even when there is nowhere to store it", async () => {
    const stored = await storeAnalysis({} as never);

    expect(stored.ok).toBe(false);
    if (stored.ok) return;
    expect(stored.error.kind).toBe("not_configured");
  });
});
