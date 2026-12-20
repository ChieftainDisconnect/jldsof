import { generateObject } from "ai";
import { z } from "zod";

import { cacheRead, cacheWrite } from "@/lib/cache";
import { languageModel, runWithFallback } from "@/lib/models/run";
import { buildExtractionPrompt, EXTRACTION_INSTRUCTIONS } from "@/lib/pipeline/prompt";
import type { NewsItem } from "@/lib/providers/news";
import { err, ok, type Result } from "@/lib/result";

/**
 * Condensing headlines into facts is pattern work, not judgement, so paying
 * Gemini rates for it would spend the analysis budget in the wrong place. Which
 * cheap model actually runs is the registry's call.
 */

const EXTRACTION_TIMEOUT_MS = 20_000;

/**
 * Keyed by the exact headline set, so this only ever returns bullets that were
 * produced from the same input. It outlives the news cache deliberately: a
 * repeat run inside the window skips the model call entirely, which is the
 * single largest saving available on a second analysis of the same coin.
 */
const CACHE_TTL_MS = 10 * 60_000;

/** Three to five is asked for in the prompt and enforced here, not in the schema. */
const MAX_BULLETS = 5;

/**
 * Deliberately unbounded. Groq rejected its own output as invalid JSON often
 * enough to matter when the array carried minItems and maxItems, and a stage
 * that degrades on a count constraint costs more than trimming a sixth bullet
 * in code costs.
 */
const BulletsSchema = z.object({
  bullets: z.array(z.string()).describe("Factual bullets drawn from the headlines."),
});

export type ExtractionResult = {
  readonly bullets: readonly string[];
  readonly model: string | null;
  readonly notices: readonly string[];
  /** True when the bullets came from the cache, so this run billed nothing for them. */
  readonly cached: boolean;
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  readonly totalTokens: number | undefined;
};

export async function extractNewsFacts(
  coinName: string,
  headlines: readonly NewsItem[],
  signal?: AbortSignal,
): Promise<Result<ExtractionResult, string>> {
  const cacheKey = `extract:${coinName}:${headlines.map((item) => item.url).join("|")}`;
  const hit = cacheRead<ExtractionResult>(cacheKey);
  // A hit is reported as a run that billed nothing, rather than as a repeat of
  // the original call's usage. Counting those tokens again would inflate the
  // cost figure precisely when the cache was saving money.
  if (hit) {
    return ok({
      ...hit,
      cached: true,
      model: null,
      notices: [],
      inputTokens: undefined,
      outputTokens: undefined,
      totalTokens: undefined,
    });
  }

  const run = await runWithFallback("extraction", async (spec) => {
    const generated = await generateObject({
      model: languageModel(spec),
      schema: BulletsSchema,
      schemaName: "NewsFacts",
      temperature: 0.1,
      // Retries belong to the registry: a rate limit here means try another
      // model, and any other failure degrades to the raw headlines anyway.
      maxRetries: 0,
      abortSignal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(EXTRACTION_TIMEOUT_MS)])
        : AbortSignal.timeout(EXTRACTION_TIMEOUT_MS),
      instructions: EXTRACTION_INSTRUCTIONS,
      prompt: buildExtractionPrompt(coinName, headlines),
    });

    return {
      value: generated,
      usage: { inputTokens: generated.usage.inputTokens, outputTokens: generated.usage.outputTokens },
    };
  });

  if (!run.ok) return err(run.error.message);

  const generated = run.data.value;
  const result: ExtractionResult = {
    bullets: generated.object.bullets.slice(0, MAX_BULLETS),
    cached: false,
    model: run.data.model,
    notices: run.data.notices,
    inputTokens: generated.usage.inputTokens,
    outputTokens: generated.usage.outputTokens,
    totalTokens: generated.usage.totalTokens,
  };

  cacheWrite(cacheKey, result, CACHE_TTL_MS);
  return ok(result);
}
