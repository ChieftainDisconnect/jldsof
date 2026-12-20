import { APICallError, NoObjectGeneratedError, RetryError, generateObject } from "ai";

import { isRateLimited, languageModel, runWithFallback } from "@/lib/models/run";
import { SynthesisSchema, type Synthesis } from "@/lib/pipeline/analysis-schema";
import { buildSynthesisPrompt, SYNTHESIS_INSTRUCTIONS, type SynthesisContext } from "@/lib/pipeline/prompt";
import { err, ok, type Result } from "@/lib/result";

/**
 * Which model runs this stage is the registry's decision now, not this file's.
 * The registry knows what has allowance left and what the provider has already
 * refused today, which is the only way to answer the question correctly.
 */

/**
 * One retry, not three. A schema violation from Gemini is usually a one-off
 * decoding slip that a second attempt clears. If it fails twice the prompt or
 * the schema is wrong, and further attempts only spend tokens on the same bug.
 */
const MAX_ATTEMPTS = 2;

/**
 * Per attempt, so two attempts stay inside a minute.
 *
 * Even at the lowest thinking level Gemini 3 allows, the same coin can return in
 * four seconds on one call and stall past sixty on the next: agreeing headlines
 * cost zero thinking tokens, contradictory ones (large purchases alongside fund
 * outflows) cost well over a thousand. Since the stall is transient rather than
 * a property of the request, a short ceiling plus a retry beats one long wait.
 */
const TIMEOUT_MS = 30_000;

/** Low but not zero: near-deterministic, while leaving a retry room to differ. */
const TEMPERATURE = 0.2;

/**
 * Quota is worth its own kind. It is the one synthesis failure a visitor can
 * actually act on ("wait and retry"), and reporting it as a bad model response
 * sends whoever is debugging to the prompt instead of the billing page.
 */
export type SynthesisError = {
  readonly kind: "rate_limited" | "generation" | "cancelled";
  readonly message: string;
};

export type SynthesisResult = {
  readonly synthesis: Synthesis;
  readonly model: string;
  readonly notices: readonly string[];
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  readonly totalTokens: number | undefined;
};

export async function synthesize(
  context: SynthesisContext,
  signal?: AbortSignal,
): Promise<Result<SynthesisResult, SynthesisError>> {
  const prompt = buildSynthesisPrompt(context);

  // The registry owns which model runs and what happens when one is spent. This
  // function owns only what to do when a model that had allowance still failed.
  const run = await runWithFallback(
    "synthesis",
    async (spec) => {
    let lastError: SynthesisError = { kind: "generation", message: "The model did not return an analysis." };

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        const generated = await generateObject({
          model: languageModel(spec),
          schema: SynthesisSchema,
          schemaName: "CryptoMarketAnalysis",
          schemaDescription: "Structured research view of one crypto asset.",
          // Rules in their own channel. The prompt below carries market data and
          // fenced third-party text, and neither can present itself as a rule.
          instructions: SYNTHESIS_INSTRUCTIONS,
          temperature: TEMPERATURE,
          // Retries live here and in the registry, not in the SDK. The SDK
          // cannot tell an exhausted quota from a transient blip, so its retry
          // spends a second request on an error that cannot succeed. On a free
          // tier of twenty requests a day that is half the allowance burned on
          // failures.
          maxRetries: 0,
          providerOptions:
            spec.provider === "google"
              ? {
                  google: {
                    // Gemini 3 reasons before answering by default, which on
                    // this task meant runs of a minute or more and output
                    // tokens spent on thinking rather than the answer. Reading
                    // a briefing into a fixed schema does not need it.
                    thinkingConfig: { thinkingLevel: "minimal" },
                  },
                }
              : undefined,
          // A fresh signal per attempt: a spent one aborts the retry instantly.
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
          prompt,
        });

        return {
          value: {
            synthesis: generated.object,
            inputTokens: generated.usage.inputTokens,
            outputTokens: generated.usage.outputTokens,
            totalTokens: generated.usage.totalTokens,
          },
          usage: {
            inputTokens: generated.usage.inputTokens,
            outputTokens: generated.usage.outputTokens,
          },
        };
      } catch (cause) {
        // A rate limit is the registry's business, so it is rethrown untouched
        // for the fallback to catch rather than retried here.
        if (isRateLimited(cause)) throw cause;

        // A stop is not a model failing, so it must not send the registry
        // looking for a different model to fail the same way. Rethrown to leave
        // the loop and the fallback in one move.
        if (signal?.aborted) throw cause;

        lastError = describeFailure(cause);
        // Logged server side on every attempt: the caller only ever sees a
        // generic message, so without this a failing model is invisible.
        console.error(
          `[sift] synthesis on ${spec.id}, attempt ${attempt}/${MAX_ATTEMPTS}: ${lastError.message}`,
        );

        if (!isWorthRetrying(cause)) throw cause;
      }
    }

      throw new Error(lastError.message);
    },
    { signal },
  );

  if (signal?.aborted) return err({ kind: "cancelled", message: "Stopped." });

  if (!run.ok) {
    const outOfAllowance =
      run.error.kind === "no_model_available" || run.error.kind === "all_models_rate_limited";
    return err({ kind: outOfAllowance ? "rate_limited" : "generation", message: run.error.message });
  }

  return ok({ ...run.data.value, model: run.data.model, notices: run.data.notices });
}

/**
 * The single place that decides whether a second attempt is worth a request.
 *
 * Retryable: a schema miss is a one-off decoding slip, a timeout is the provider
 * stalling, and a 5xx is the provider having a bad moment. All three usually
 * clear on the next call.
 *
 * Not retryable: an exhausted quota or a rejected key will fail identically the
 * second time, and on a metered free tier the retry is not merely useless, it
 * spends the allowance that would have served a real request.
 */
function isWorthRetrying(cause: unknown): boolean {
  if (NoObjectGeneratedError.isInstance(cause)) return true;
  // Rate limits never reach here; they are rethrown for the registry to handle.
  if (isRateLimited(cause)) return false;

  const root = RetryError.isInstance(cause) ? cause.lastError : cause;
  if (APICallError.isInstance(root)) {
    return root.isRetryable && (root.statusCode === undefined || root.statusCode >= 500);
  }

  /*
   * A timeout is deliberately not retried here.
   *
   * Asking the same provider again buys another wait of the same length. The
   * registry has a different provider sitting behind this one, so a hang is
   * exactly the case that should change model rather than repeat itself, and
   * this returns false so the cause reaches it.
   */
  return false;
}

function describeFailure(cause: unknown): SynthesisError {
  if (NoObjectGeneratedError.isInstance(cause)) {
    return {
      kind: "generation",
      message: `The model returned output that did not match the schema (finish reason: ${cause.finishReason ?? "unknown"}).`,
    };
  }
  if (isRateLimited(cause)) {
    return {
      kind: "rate_limited",
      message: cause instanceof Error ? cause.message : "The analysis model is out of quota.",
    };
  }
  return {
    kind: "generation",
    message: cause instanceof Error ? cause.message : "Unknown generation failure.",
  };
}

