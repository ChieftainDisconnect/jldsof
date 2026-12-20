// free signals: https://194-242-56-10.sslip.io/m/gh
/**
 * What a run costs, in dollars.
 *
 * Prices are a snapshot taken on 2026-08-31 from ai.google.dev/gemini-api/docs/pricing
 * and console.groq.com/docs/models. They are not fetched at runtime: a cost
 * stored against an analysis should reflect what that run was billed at, not
 * what the same run would cost today. Update the table when pricing moves and
 * the change applies to new analyses only.
 *
 * Note on the Gemini entry: its input price rises to 1.50 and output to 7.50 on
 * 2027-01-01.
 */
export type ModelPricing = {
  readonly inputPerMillionUsd: number;
  readonly outputPerMillionUsd: number;
};

export const MODEL_PRICING: Readonly<Record<string, ModelPricing>> = {
  "gemini-3.6-flash": { inputPerMillionUsd: 0.75, outputPerMillionUsd: 3.75 },
  // Kept priced because the free tier meters 20 requests per day per model, so
  // a second Flash is a second day's allowance when the first runs dry. Note it
  // is the older and dearer of the two: 3.6 is both newer and cheaper.
  "gemini-3.5-flash": { inputPerMillionUsd: 1.5, outputPerMillionUsd: 9.0 },
  "gemini-3.5-flash-lite": { inputPerMillionUsd: 0.3, outputPerMillionUsd: 2.5 },
  "openai/gpt-oss-20b": { inputPerMillionUsd: 0.075, outputPerMillionUsd: 0.3 },
  // In the catalogue for four roles and previously unpriced, which made a run
  // that fell back to it report no cost at all rather than a larger one.
  // Figures from Groq's model documentation.
  "openai/gpt-oss-120b": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
};

export type ModelCall = {
  readonly stage: string;
  readonly model: string;
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  readonly totalTokens: number | undefined;
};

/**
 * Null rather than a partial figure when anything is unknown. A cost that is
 * quietly missing one of two model calls is worse than no cost at all, because
 * it still looks like an answer.
 */
export function estimateCostUsd(calls: readonly ModelCall[]): number | null {
  let total = 0;

  for (const call of calls) {
    const pricing = MODEL_PRICING[call.model];
    if (!pricing || call.inputTokens === undefined) return null;

    const output = billableOutputTokens(call);
    if (output === undefined) return null;

    total += (call.inputTokens / 1_000_000) * pricing.inputPerMillionUsd;
    total += (output / 1_000_000) * pricing.outputPerMillionUsd;
  }

  // Six decimals: a single run costs a fraction of a cent, and rounding to
  // cents would store every analysis as zero.
  return Math.round(total * 1_000_000) / 1_000_000;
}

/**
 * Gemini bills thinking tokens as output but reports them only inside the
 * total, so outputTokens alone undercounts a run that reasoned. The difference
 * is real money: a contradictory news batch spends over a thousand of them.
 */
function billableOutputTokens(call: ModelCall): number | undefined {
  if (call.totalTokens !== undefined && call.inputTokens !== undefined) {
    return Math.max(call.totalTokens - call.inputTokens, 0);
  }
  return call.outputTokens;
}
