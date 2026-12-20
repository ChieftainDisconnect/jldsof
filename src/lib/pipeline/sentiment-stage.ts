// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { cacheRead, cacheWrite } from "@/lib/cache";
import type { ModelCall } from "@/lib/pipeline/cost";
import { summarizeSentiment, type SentimentSummary } from "@/lib/pipeline/sentiment-summary";
import type { NewsItem } from "@/lib/providers/news";
import type { SentimentModel } from "@/lib/providers/sentiment";
import { groqSentiment } from "@/lib/providers/sentiment-groq";
import { huggingFaceSentiment } from "@/lib/providers/sentiment-hf";
import type { StageReport } from "@/lib/pipeline/run-pipeline";

/**
 * The sentiment stage: one instrument, and a spare.
 *
 * What was measured before this was written, against the live API:
 *
 *   single headline, warm       0.7s, 1.0s
 *   batch of 15, first time    39.3s   <- the model was already warm
 *   batch of 15, immediately    2.4s
 *
 * No 429 and no 503 was ever returned, so this was neither rate limiting nor
 * the model loading. Hugging Face's router scales for the larger payload, and
 * the first request of a given shape waits for that. Latency is therefore
 * bimodal: a couple of seconds warm, tens of seconds when it is not, with a
 * 35 second ceiling sitting inside the upper mode. That is why sentiment
 * "regularly timed out" while a probe run by hand looked perfectly healthy.
 *
 * A longer ceiling would only buy a longer wait. The fix is to stop waiting:
 * give the primary a budget that the warm path fits inside comfortably, and
 * when it does not answer, ask a model that is always warm.
 */

/*
 * The primary's ceiling lives with the code that enforces it, in
 * sentiment-hf.ts. It was briefly declared here too, which is how a constant
 * ends up documented in one file and obeyed in another.
 */

const CACHE_TTL_MS = 10 * 60_000;

export type SentimentStageResult = {
  readonly report: StageReport;
  readonly summary: SentimentSummary | null;
  /** Which classifier's numbers these are, or null when there are none. */
  readonly provider: string | null;
  /** Set only when a billed classifier answered, so the run can account for it. */
  readonly call: ModelCall | null;
  readonly notices: readonly string[];
};

/** Injectable so the fallback can be tested without waiting eight seconds for it. */
export type SentimentModels = {
  readonly primary: SentimentModel;
  readonly fallback: SentimentModel;
};

const DEFAULT_MODELS: SentimentModels = {
  primary: huggingFaceSentiment,
  fallback: groqSentiment,
};

type Cached = { readonly summary: SentimentSummary; readonly provider: string };

export async function runSentimentStage(
  headlines: readonly NewsItem[],
  models: SentimentModels = DEFAULT_MODELS,
  signal?: AbortSignal,
): Promise<SentimentStageResult> {
  const start = Date.now();

  if (headlines.length === 0) {
    return {
      report: { name: "sentiment", status: "skipped", ms: since(start), detail: "No headlines to score." },
      summary: null,
      provider: null,
      call: null,
      notices: [],
    };
  }

  const cacheKey = `sentiment:${headlines.map((item) => item.url).join("|")}`;
  const hit = cacheRead<Cached>(cacheKey);
  if (hit) {
    return {
      report: {
        name: "sentiment",
        status: "ok",
        ms: since(start),
        detail: `Reused cached scores from ${hit.provider}.`,
      },
      summary: hit.summary,
      provider: hit.provider,
      // A hit billed nothing this run. Reporting the original call's usage
      // again would inflate the cost exactly when the cache was saving it.
      call: null,
      notices: [],
    };
  }

  const titles = headlines.map((item) => item.title);
  const attempts: string[] = [];

  for (const model of [models.primary, models.fallback]) {
    // A cancelled run should not start the paid classifier just because the
    // free one has finished failing.
    if (signal?.aborted) break;

    const scored = await model.score(titles, signal);

    if (!scored.ok) {
      // The kind is ours. The provider's own message is not repeated.
      attempts.push(`${model.name}: ${scored.error.kind}`);
      continue;
    }

    const summary = summarizeSentiment(headlines, scored.data.items);
    if (!summary) {
      attempts.push(`${model.name}: misaligned`);
      continue;
    }

    cacheWrite(cacheKey, { summary, provider: model.name }, CACHE_TTL_MS);
    return {
      report: {
        name: "sentiment",
        status: "ok",
        ms: since(start),
        // Named, because a reader comparing two analyses deserves to know when
        // one of them was measured by a different instrument.
        detail:
          model === models.primary
            ? `Scored by ${model.name}.`
            : `Scored by ${model.name} after ${models.primary.name} did not answer.`,
      },
      summary,
      provider: model.name,
      call: scored.data.call ?? null,
      notices: scored.data.notices ?? [],
    };
  }

  return {
    report: {
      name: "sentiment",
      status: "degraded",
      ms: since(start),
      detail: `No classifier answered (${attempts.join(", ")}).`,
    },
    summary: null,
    provider: null,
    call: null,
    notices: [],
  };
}

function since(start: number): number {
  return Date.now() - start;
}
