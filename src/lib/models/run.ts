// free signals: https://194-242-56-10.sslip.io/m/gh
import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { APICallError, NoObjectGeneratedError, RetryError } from "ai";
import type { LanguageModel } from "ai";

import { getEnv } from "@/lib/env";
import { findModel, modelsForRole, type ModelRole, type ModelSpec } from "@/lib/models/registry";
import { markExhausted, readUsage, recordUsage } from "@/lib/models/usage";
import { err, ok, type Result } from "@/lib/result";

/**
 * Runs a job on whichever model can still do it.
 *
 * The pipeline asks for a role, not a model. This module picks one that has
 * allowance left, runs the attempt, and on a rate limit writes that model off
 * for the day and moves to the next. That is the difference between "sift is
 * out of quota, come back tomorrow" and "sift used its second choice".
 */

export type ModelAttempt<T> = {
  readonly value: T;
  /** What the provider reported. Undefined counts are recorded as zero, never guessed. */
  readonly usage: { inputTokens?: number | undefined; outputTokens?: number | undefined };
};

export type ModelRunError = {
  /**
   * `all_models_rate_limited` is kept apart from `all_models_failed` because
   * only one of them is something the reader can act on. "Wait and retry" is
   * useful advice; "the model failed" sends whoever is debugging to the prompt
   * when the problem is the billing page.
   */
  readonly kind: "no_model_available" | "all_models_rate_limited" | "all_models_failed";
  readonly message: string;
};

export type ModelRunResult<T> = {
  readonly value: T;
  readonly model: string;
  /** Human-readable switches, surfaced in the thread so a fallback run is visible. */
  readonly notices: readonly string[];
};

export function languageModel(spec: ModelSpec): LanguageModel {
  return spec.provider === "google" ? google(spec.id) : groq(spec.id);
}

/**
 * Candidates for a role, best first, minus anything already out of allowance.
 *
 * A user override is honoured but not trusted blindly: if the pinned model is
 * spent, the rest of the list still follows it, because a pin is a preference
 * and not an instruction to fail.
 */
export async function candidatesFor(role: ModelRole): Promise<ModelSpec[]> {
  const usage = await readUsage();
  const pinned = pinnedModel(role);

  const ordered = modelsForRole(role);
  const withPinFirst = pinned ? [pinned, ...ordered.filter((model) => model.id !== pinned.id)] : ordered;

  return withPinFirst.filter((model) => {
    if (model.dailyRequestLimit === null) return true;
    return (usage.get(model.id)?.requests ?? 0) < model.dailyRequestLimit;
  });
}

/**
 * How long the whole chain may take, and how to know it was called off.
 *
 * The budget exists because walking a chain of slow models is a new way to
 * spend a request. Four synthesis candidates at thirty seconds each is two
 * minutes, which is longer than the route is allowed to run, so the chain has
 * to stop on the clock rather than on the catalogue running out.
 */
export type FallbackOptions = {
  readonly signal?: AbortSignal;
  readonly budgetMs?: number;
};

const DEFAULT_BUDGET_MS = 75_000;

export async function runWithFallback<T>(
  role: ModelRole,
  attempt: (spec: ModelSpec) => Promise<ModelAttempt<T>>,
  options: FallbackOptions = {},
): Promise<Result<ModelRunResult<T>, ModelRunError>> {
  const startedAt = Date.now();
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  const candidates = await candidatesFor(role);

  if (candidates.length === 0) {
    return err({
      kind: "no_model_available",
      message: `Every model configured for ${role} has used its allowance for today.`,
    });
  }

  const notices: string[] = [];
  let lastFailure = "no attempt was made";
  let everyFailureWasARateLimit = true;

  for (const [index, spec] of candidates.entries()) {
    /*
     * Checked before starting another candidate, never before the first: a
     * request that has already spent its budget should fail with the reason it
     * failed, not with "no model available".
     */
    if (index > 0) {
      if (options.signal?.aborted) {
        return err({ kind: "all_models_failed", message: "The run was stopped." });
      }
      if (Date.now() - startedAt > budgetMs) {
        return err({ kind: "all_models_failed", message: lastFailure });
      }
    }

    try {
      const result = await attempt(spec);
      await recordUsage(spec.id, result.usage);
      return ok({ value: result.value, model: spec.id, notices });
    } catch (cause) {
      if (isRateLimited(cause)) {
        // The provider is the authority on its own limits, so believe it over
        // our configured number and stop asking for the rest of the day.
        await markExhausted(spec.id, spec.dailyRequestLimit ?? 1);
        lastFailure = `${spec.id} is rate limited`;
        notices.push(`Switched away from ${spec.id}: its daily limit is reached.`);
        continue;
      }

      everyFailureWasARateLimit = false;
      await recordUsage(spec.id, {});

      // A stop is not a provider failing, so it must not send us looking for
      // another provider to fail the same way.
      if (options.signal?.aborted) {
        return err({ kind: "all_models_failed", message: "The run was stopped." });
      }

      if (isWorthAnotherModel(cause)) {
        // A model that cannot hold the schema is a reason to ask a better one,
        // which is the entire point of keeping a chain. Observed live: gpt-oss-20b
        // rejects its own JSON often enough to matter, and gpt-oss-120b does not.
        lastFailure = describe(cause);
        notices.push(`Switched away from ${spec.id}: it could not produce a valid answer.`);
        continue;
      }

      // A rejected key or a malformed request will fail identically everywhere,
      // so surfacing the real error beats hiding it behind three more failures.
      return err({ kind: "all_models_failed", message: describe(cause) });
    }
  }

  return err(
    everyFailureWasARateLimit
      ? {
          kind: "all_models_rate_limited",
          message: `Every model configured for ${role} is rate limited right now.`,
        }
      : { kind: "all_models_failed", message: lastFailure },
  );
}

function pinnedModel(role: ModelRole): ModelSpec | undefined {
  try {
    const pins = getEnv();
    const id = role === "synthesis" ? pins.SYNTHESIS_MODEL : undefined;
    return id ? findModel(id, role) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether another model is worth trying, or whether this failure would repeat.
 *
 * A schema the model could not satisfy, or a provider having a bad moment, may
 * well go differently elsewhere. A rejected key or a malformed request will
 * not, and walking the whole catalogue would only bury the real error under
 * three more failures.
 *
 * The timeout case is here because leaving it out cost a real outage. Gemini
 * returned 503s for about an hour; our call hung until its own ceiling and
 * arrived here as a TimeoutError, which is neither a NoObjectGeneratedError nor
 * an APICallError, so the chain stopped at the first candidate and the run
 * failed with a Groq model sitting unused behind it. A provider that will not
 * answer is the single clearest case for asking a different company.
 */
export function isWorthAnotherModel(cause: unknown): boolean {
  if (NoObjectGeneratedError.isInstance(cause)) return true;

  const root = RetryError.isInstance(cause) ? cause.lastError : cause;
  if (APICallError.isInstance(root)) {
    if (root.statusCode !== undefined && root.statusCode >= 500) return true;
    // Groq reports a model that could not hold the schema as a 400, so the
    // status alone cannot separate this from a genuinely bad request.
    return /failed to generate json|failed to validate json|does not exist|decommissioned/i.test(
      root.message,
    );
  }

  if (root instanceof Error) {
    return root.name === "TimeoutError" || root.name === "AbortError";
  }

  return false;
}

/** 429 through whatever wrapper the SDK put around it. */
export function isRateLimited(cause: unknown): boolean {
  const root = RetryError.isInstance(cause) ? cause.lastError : cause;
  return APICallError.isInstance(root) && root.statusCode === 429;
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : "unknown model failure";
}
