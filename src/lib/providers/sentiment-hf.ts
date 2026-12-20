import { z } from "zod";

import { getEnv } from "@/lib/env";
import type {
  ItemSentiment,
  SentimentError,
  SentimentModel,
  SentimentScores,
} from "@/lib/providers/sentiment";
import { err, ok, type Result } from "@/lib/result";

/** FinBERT is trained on financial text, which is closer to market news than a general model. */
const MODEL = "ProsusAI/finbert";

/**
 * The old api-inference.huggingface.co host no longer resolves. Inference now
 * runs behind the router, with the provider named in the path.
 */
const API_URL = `https://router.huggingface.co/hf-inference/models/${MODEL}`;

/**
 * Measured against the live API, batch of fifteen headlines:
 *
 *   warm             0.7s - 2.4s
 *   first of a shape 39.3s, with the model already warm from earlier calls
 *
 * Never a 429 and never a 503, so this is not rate limiting and not the model
 * loading; it is the router scaling up for the payload. Eight seconds clears
 * the warm path threefold and abandons the scale-up, which the fallback
 * classifier covers in about a second. The previous ceiling was 35s, chosen to
 * outlast a cold start, which meant every slow run cost 35 seconds and then
 * produced nothing.
 */
export const HF_TIMEOUT_MS = 8_000;

/**
 * No retry. A second attempt is another wait of the same length for the same
 * scale-up, and the stage has a faster answer available.
 */

/** One array of class scores per input, in input order. */
const ResponseSchema = z.array(z.array(z.object({ label: z.string(), score: z.number() })));

export const huggingFaceSentiment: SentimentModel = {
  name: MODEL,
  async score(
    texts: readonly string[],
    signal?: AbortSignal,
  ): Promise<Result<SentimentScores, SentimentError>> {
    if (texts.length === 0) return ok({ items: [] });

    let token: string | undefined;
    try {
      token = getEnv().HF_TOKEN;
    } catch {
      return err({ kind: "not_configured", message: "Environment is not configured correctly." });
    }

    if (!token) {
      return err({ kind: "not_configured", message: "HF_TOKEN is not set." });
    }

    const ceiling = AbortSignal.timeout(HF_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(API_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        // top_k null returns every class. Without it the API returns only the
        // winning label, which is not enough to compute a signed score.
        body: JSON.stringify({ inputs: texts, parameters: { top_k: null } }),
        signal: signal ? AbortSignal.any([signal, ceiling]) : ceiling,
        cache: "no-store",
      });
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === "TimeoutError";
      return err({ kind: timedOut ? "timeout" : "network", message: "Hugging Face did not respond." });
    }

    if (response.status === 429) {
      return err({ kind: "rate_limited", message: "Hugging Face rate limit reached." });
    }
    if (response.status === 503) {
      // The model is waking up. Named rather than folded into bad_response,
      // because it is the one failure that would have succeeded given time,
      // and the fallback exists precisely so nobody waits for it.
      return err({ kind: "timeout", message: "Hugging Face is loading the model." });
    }
    if (!response.ok) {
      return err({ kind: "bad_response", message: `Hugging Face responded with ${response.status}.` });
    }

    const body: unknown = await response.json().catch(() => null);
    const parsed = ResponseSchema.safeParse(body);
    if (!parsed.success || parsed.data.length !== texts.length) {
      return err({ kind: "bad_response", message: "Hugging Face returned an unexpected shape." });
    }

    return ok({ items: parsed.data.map(toItemSentiment) });
  },
};

function toItemSentiment(classes: ReadonlyArray<{ label: string; score: number }>): ItemSentiment {
  const find = (label: string) => classes.find((entry) => entry.label.toLowerCase() === label)?.score ?? 0;
  return { positive: find("positive"), negative: find("negative"), neutral: find("neutral") };
}
